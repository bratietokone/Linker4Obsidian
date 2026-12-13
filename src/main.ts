import {
  App, Editor, MarkdownView, Modal, Notice, Plugin, PluginSettingTab,
  Setting, TFile, getLanguage
} from 'obsidian';
import { EditorView, ViewUpdate } from '@codemirror/view';
import { createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki,
  getExternalEditorExtension, handleExternalAnchorClick, ExternalInsertModal, openExternalTarget, collectRenderableExternalLinks,
  type ExternalFormat, type ExternalOpenMode } from './externalLinks';
import { pickLocalPath } from './externalPlatform';
import { createPlan, checkedOutput, lineEdits, StaleConversionError, type ConversionPlan } from './conversion/plan';
import { TRANSLATIONS, localeFromLanguage, type TranslationKey, type UiLocale, type LanguagePreference } from './locales';

type Behavior = 'link' | 'embed';
type Category = 'markdown' | 'image' | 'pdf' | 'video' | 'audio' | 'other';
type Rules = Record<Category, Behavior>;

interface LinkerSettings {
  language: LanguagePreference;
  externalEnabled: boolean;
  externalFormat: ExternalFormat;
  externalOpenMode: ExternalOpenMode;
  automaticWiki: boolean;
  automaticYouTube: boolean;
  pasteYouTube: boolean;
  rules: Rules;
  additionalEmbedExtensions: string;
  additionalLinkExtensions: string;
}

const DEFAULT_SETTINGS: LinkerSettings = {
  language: 'auto',
  externalEnabled: true,
  externalFormat: 'markdown',
  externalOpenMode: 'open',
  automaticWiki: true,
  automaticYouTube: true,
  // Keep existing data.json keys: automaticYouTube = master switch,
  // pasteYouTube = automatic handling (paste and typing).
  pasteYouTube: true,
  rules: { markdown: 'link', image: 'embed', pdf: 'embed', video: 'embed', audio: 'embed', other: 'link' },
  additionalEmbedExtensions: '',
  additionalLinkExtensions: ''
};

/** Only interface text is localized; generated note content is never translated. */
function resolvedLocale(settings: LinkerSettings): UiLocale {
  return localeFromLanguage(settings.language === 'auto' ? getLanguage() : settings.language);
}
function tr(settings: LinkerSettings, key: TranslationKey, params: Record<string, string | number> = {}): string {
  return TRANSLATIONS[resolvedLocale(settings)][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
}

const EXTENSIONS: Record<Exclude<Category, 'other'>, string[]> = {
  markdown: ['md', 'markdown'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'],
  pdf: ['pdf'],
  video: ['mp4', 'webm', 'mov', 'mkv', 'ogv'],
  audio: ['mp3', 'm4a', 'ogg', 'oga', 'wav', 'flac', 'opus']
};

function extensionList(value: string): Set<string> {
  return new Set(value.split(/[\s,;]+/).map(x => x.trim().replace(/^\./, '').toLowerCase()).filter(Boolean));
}

function linkBehavior(target: string, sourcePath: string, app: App, settings: LinkerSettings): Behavior {
  const rawPath = target.split('|', 1)[0].split('#', 1)[0].trim();
  const decodedPath = rawPath.replace(/\\([\\[\]#|])/g, '$1');
  let ext = /\.([a-zA-Z0-9]+)$/.exec(decodedPath)?.[1]?.toLowerCase();
  if (!ext) {
    const linkedFile = app.metadataCache.getFirstLinkpathDest(decodedPath, sourcePath);
    if (linkedFile) ext = linkedFile.extension.toLowerCase();
  }
  if (!ext) return settings.rules.other;
  // Additional link extensions have priority over additional embed extensions.
  if (extensionList(settings.additionalLinkExtensions).has(ext)) return 'link';
  if (extensionList(settings.additionalEmbedExtensions).has(ext)) return 'embed';
  for (const [category, extensions] of Object.entries(EXTENSIONS)) {
    if (extensions.includes(ext)) return settings.rules[category as Category];
  }
  return settings.rules.other;
}

function youtubeEmbed(text: string): string | null {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  const youtubeHost = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host);
  const shortHost = ['youtu.be', 'www.youtu.be'].includes(host);
  if (!youtubeHost && !shortHost) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;
  if (shortHost) videoId = parts[0] || null;
  else if (parts[0] === 'watch') videoId = url.searchParams.get('v');
  else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) videoId = parts[1] || null;
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return null;
  const normalized = new URL('https://www.youtube.com/watch');
  normalized.searchParams.set('v', videoId);
  const timestamp = url.searchParams.get('t') || url.searchParams.get('start');
  if (timestamp && /^[\dhms]+$/i.test(timestamp)) normalized.searchParams.set('t', timestamp);
  return `![](${normalized.toString()})`;
}

function inInlineCode(line: string, position: number): boolean {
  let activeTicks = 0;
  for (let i = 0; i < position;) {
    if (line[i] === '\\') { i += 2; continue; }
    if (line[i] !== '`') { i++; continue; }
    let end = i;
    while (end < line.length && line[end] === '`') end++;
    const ticks = end - i;
    if (!activeTicks) activeTicks = ticks;
    else if (activeTicks === ticks) activeTicks = 0;
    i = end;
  }
  return activeTicks !== 0;
}

interface TransformResult { text: string; changes: number; }
interface Span { from: number; to: number; }
function intersects(span: Span, changed?: Span): boolean {
  return !changed || (span.from <= changed.to && span.to >= changed.from);
}

/** Pure-ish content transformation; no vault write. Kept exportable for tests. */
function transformText(
  text: string, sourcePath: string, app: App, settings: LinkerSettings,
  touched?: Span, only?: 'wiki' | 'youtube'
): TransformResult {
  let changes = 0;
  let result = '';
  let pos = 0;
  let inFrontmatter = false;
  let inFence: { marker: string; width: number } | null = null;
  let inComment = false;
  let index = 0;
  // Preserve original line endings (CRLF included).
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  for (const wholeLine of lines) {
    const ending = wholeLine.endsWith('\n') ? '\n' : '';
    const raw = ending ? wholeLine.slice(0, -1) : wholeLine;
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const trailing = raw.endsWith('\r') ? '\r' + ending : ending;
    const trimmed = line.trim();
    let skip = false;
    if (index === 0 && (trimmed === '---' || trimmed === '+++')) {
      inFrontmatter = true;
      skip = true;
    } else if (inFrontmatter) {
      skip = true;
      if (trimmed === '---' || trimmed === '+++' || trimmed === '...') inFrontmatter = false;
    } else {
      const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (inFence) {
        skip = true;
        if (fence && fence[1][0] === inFence.marker && fence[1].length >= inFence.width &&
          new RegExp(`^ {0,3}${inFence.marker === '`' ? '`' : '~'}{${inFence.width},}\\s*$`).test(line)) {
          inFence = null;
        }
      } else if (fence) {
        skip = true;
        inFence = { marker: fence[1][0], width: fence[1].length };
      }
    }

    // Avoid rewriting HTML comments, even when they cover multiple lines.
    if (!skip && (inComment || line.includes('<!--'))) {
      const start = inComment ? 0 : line.indexOf('<!--');
      const end = line.indexOf('-->', start + (inComment ? 0 : 4));
      if (start >= 0 && end < 0) inComment = true;
      if (end >= 0) inComment = false;
      // Conservative: don't change links on a line with comments.
      skip = true;
    }
    if (skip) {
      result += wholeLine;
      pos += wholeLine.length;
      index++;
      continue;
    }

    let next = line;
    if (only !== 'youtube' && settings.automaticWiki) {
      const wiki = /(!?)\[\[([^\]\r\n]+)\]\]/g;
      const edits: { start: number; end: number; replacement: string }[] = [];
      for (const match of line.matchAll(wiki)) {
        const start = match.index;
        const end = start + match[0].length;
        if ((start > 0 && line[start - 1] === '\\') || inInlineCode(line, start) ||
          !intersects({ from: pos + start, to: pos + end }, touched)) continue;
        // external: is a separate link namespace, never an attachment.
        if (match[2].startsWith('external:')) continue;
        const desired = linkBehavior(match[2], sourcePath, app, settings);
        // An explicit embed was a deliberate user choice: do not undo it.
        if (match[1] === '!' && desired === 'link') continue;
        const replacement = `${desired === 'embed' ? '!' : ''}[[${match[2]}]]`;
        if (replacement !== match[0]) edits.push({ start, end, replacement });
      }
      for (const edit of edits.reverse()) {
        next = next.slice(0, edit.start) + edit.replacement + next.slice(edit.end);
        changes++;
      }
    }

    if (only !== 'wiki' && settings.automaticYouTube && !next.includes('`')) {
      // Only a standalone URL/Markdown link becomes a media block. A URL in a
      // paragraph remains a normal hyperlink to avoid breaking prose.
      const standalone = /^(\s*)(<?https?:\/\/[^\s<>]+>?|\[[^\]\r\n]*\]\((https?:\/\/[^\s)]+)\))(\s*)$/.exec(next);
      if (standalone && intersects({ from: pos, to: pos + line.length }, touched)) {
        let candidate = standalone[3] || standalone[2];
        candidate = candidate.replace(/^</, '').replace(/>$/, '');
        const embed = youtubeEmbed(candidate);
        if (embed) {
          const replacement = `${standalone[1]}${embed}${standalone[4]}`;
          if (replacement !== next) { next = replacement; changes++; }
        }
      }
    }
    result += next + trailing;
    pos += wholeLine.length;
    index++;
  }
  return { text: result, changes };
}

function diffExamples(before: string, after: string, settings: LinkerSettings, limit = 6): string[] {
  const a = before.split('\n'), b = after.split('\n');
  const examples: string[] = [];
  for (let i = 0; i < Math.min(a.length, b.length) && examples.length < limit; i++) {
    if (a[i] === b[i]) continue;
    const clip = (s: string) => s.trim().slice(0, 100);
    examples.push(tr(settings, 'lineExample', { line: i + 1, before: clip(a[i]), after: clip(b[i]) }));
  }
  return examples;
}

class ConfirmModal extends Modal {
  private confirmed = false;
  constructor(app: App, private titleText: string, private description: string,
    private examples: string[], private settings: LinkerSettings, private onConfirm: () => Promise<void>, private onDismiss: () => void) { super(app); }
  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: this.titleText });
    contentEl.createEl('p', { text: this.description });
    if (this.examples.length) {
      const list = contentEl.createEl('ul');
      for (const example of this.examples.slice(0, 20)) list.createEl('li', { text: example });
      if (this.examples.length > 20) contentEl.createEl('p', { text: tr(this.settings, 'moreExamples', { count: this.examples.length - 20 }) });
    }
    new Setting(contentEl)
      .addButton(btn => btn.setButtonText(tr(this.settings, 'cancel')).onClick(() => this.close()))
      .addButton(btn => btn.setButtonText(tr(this.settings, 'apply')).setCta().onClick(async () => {
        if (this.confirmed) return;
        this.confirmed = true;
        this.close();
        try { await this.onConfirm(); }
        catch (err) { console.error('Linker: conversion failed', err); new Notice(tr(this.settings, 'modalError')); }
      }));
  }
  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) this.onDismiss();
  }
}

export default class LinkerPlugin extends Plugin {
  settings: LinkerSettings = DEFAULT_SETTINGS;
  private applying = new WeakSet<EditorView>();
  private refreshExternalLinks: () => void = () => {};

  private conversionBusy = false;
  private manualApplying = false;

  private editorsFor(file: TFile): Editor[] {
    const editors = new Set<Editor>();
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file?.path === file.path) editors.add(view.editor);
    }
    return [...editors];
  }

  private conversionKey(): string {
    const s = this.settings;
    return JSON.stringify([s.automaticWiki, s.automaticYouTube,
      s.rules.markdown, s.rules.image, s.rules.pdf, s.rules.video, s.rules.audio, s.rules.other,
      s.additionalEmbedExtensions, s.additionalLinkExtensions]);
  }

  private beginConversion(): (() => void) | null {
    if (this.conversionBusy) { new Notice(tr(this.settings, 'conversionBusy')); return null; }
    this.conversionBusy = true;
    let released = false;
    return () => {
      if (!released) { released = true; this.conversionBusy = false; }
    };
  }

  private planIsCurrent(file: TFile, plan: ConversionPlan, key: string): boolean {
    return this.conversionKey() === key && file.path === plan.path &&
      this.app.vault.getAbstractFileByPath(plan.path) === file;
  }

  private applyEditor(editor: Editor, before: string, after: string): void {
    const changes = lineEdits(before, after).map(edit => ({
      from: editor.offsetToPos(edit.from), to: editor.offsetToPos(edit.to), text: edit.text
    }));
    if (!changes.length) return;
    this.manualApplying = true;
    try { editor.transaction({ changes }); }
    finally { this.manualApplying = false; }
  }

  async onload(): Promise<void> {
    const saved = await this.loadData() as Partial<LinkerSettings> | null;
    this.settings = { ...DEFAULT_SETTINGS, ...saved, rules: { ...DEFAULT_SETTINGS.rules, ...saved?.rules } };
    this.addSettingTab(new LinkerSettingTab(this.app, this));
    const externalTranslate = (key: string, params: Record<string, string | number> = {}) =>
      tr(this.settings, key as TranslationKey, params);
    const externalLinks = getExternalEditorExtension(() => this.settings, externalTranslate);
    this.registerEditorExtension(externalLinks.extension);
    this.refreshExternalLinks = externalLinks.refresh;
    if (typeof document !== 'undefined') {
      this.registerDomEvent(document, 'click', (event: MouseEvent) =>
        handleExternalAnchorClick(event, this.settings, externalTranslate), true);
    }

    this.addCommand({
      id: 'insert-external-file-link',
      name: tr(this.settings, 'externalInsertFile'),
      editorCallback: (editor: Editor) => {
        if (!this.settings.externalEnabled) return;
        new ExternalInsertModal(this.app, editor, 'file',
          () => this.settings.externalFormat, externalTranslate).open();
      }
    });
    this.addCommand({
      id: 'insert-external-folder-link',
      name: tr(this.settings, 'externalInsertFolder'),
      editorCallback: (editor: Editor) => {
        if (!this.settings.externalEnabled) return;
        new ExternalInsertModal(this.app, editor, 'directory',
          () => this.settings.externalFormat, externalTranslate).open();
      }
    });

    this.registerEditorExtension(EditorView.updateListener.of((update: ViewUpdate) => {
      const autoYouTube = this.settings.automaticYouTube && this.settings.pasteYouTube;
      if (this.manualApplying || !update.docChanged || !(this.settings.automaticWiki || autoYouTube) ||
        this.applying.has(update.view) || !update.view.hasFocus) return;
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== 'md') return;
      const ranges: Span[] = [];
      let promising = false;
      update.changes.iterChanges((_fromA, _toA, fromB, toB, inserted) => {
        const insertedText = inserted.toString();
        const changedLine = update.state.doc.lineAt(Math.min(fromB, update.state.doc.length)).text;
        const wikiNearby = this.settings.automaticWiki && changedLine.includes('[[') && changedLine.includes(']]');
        // React to pasted URLs and links, and also to a delimiter that
        // finishes typing a URL. Do not rewrite an unfinished URL mid-entry.
        const completedByDelimiter = /\s/.test(insertedText) &&
          (/https?:\/\//.test(changedLine) ||
           /https?:\/\//.test(update.state.doc.lineAt(Math.max(0, fromB - 1)).text));
        const youtubeNearby = autoYouTube &&
          (/https?:\/\//.test(insertedText) || insertedText.includes('](') || completedByDelimiter);
        if (insertedText.length && (wikiNearby || youtubeNearby)) {
          ranges.push({ from: fromB, to: toB });
          promising = true;
        }
      });
      if (!promising) return;
      const originalDoc = update.state.doc;
      queueMicrotask(() => {
        const view = update.view;
        if (view.state.doc !== originalDoc || !view.hasFocus) return;
        const path = this.app.workspace.getActiveFile()?.path;
        if (path !== file.path) return;
        const input = view.state.doc.toString();
        // Convert only links intersecting text just entered, not old links on
        // the same line or elsewhere in the note.
        let output = input;
        // The master switch allows manual Ctrl+P conversion. This derived
        // configuration disables only *automatic* editor transformations.
        const autoSettings: LinkerSettings = {
          ...this.settings,
          automaticYouTube: this.settings.automaticYouTube && this.settings.pasteYouTube
        };
        // Work from the end: offsets stay stable until all replacements are done.
        for (const range of ranges.sort((a, b) => b.from - a.from)) {
          // Replacements can alter offsets. One range per transaction is the
          // normal case; for multi-line paste use the envelope instead below.
          if (ranges.length > 1) break;
          output = transformText(output, file.path, this.app, autoSettings, range).text;
        }
        if (ranges.length > 1) {
          const envelope = { from: Math.min(...ranges.map(r => r.from)), to: Math.max(...ranges.map(r => r.to)) };
          output = transformText(input, file.path, this.app, autoSettings, envelope).text;
        }
        if (output === input) return;
        // Minimal change set preserves cursor/selection mapping and undo history.
        let from = 0;
        while (from < input.length && from < output.length && input[from] === output[from]) from++;
        let oldEnd = input.length, newEnd = output.length;
        while (oldEnd > from && newEnd > from && input[oldEnd - 1] === output[newEnd - 1]) { oldEnd--; newEnd--; }
        this.applying.add(view);
        try { view.dispatch({ changes: { from, to: oldEnd, insert: output.slice(from, newEnd) } }); }
        finally { this.applying.delete(view); }
      });
    }));

    this.registerEvent(this.app.workspace.on('editor-paste', (event: ClipboardEvent, editor: Editor) => {
      if (event.defaultPrevented || !this.settings.automaticYouTube || !this.settings.pasteYouTube) return;
      const clipboard = event.clipboardData;
      if (!clipboard || clipboard.files.length > 0) return;
      const text = clipboard.getData('text/plain').trim();
      const embed = youtubeEmbed(text);
      if (!embed) return;
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== 'md') return;
      // Do not alter literal pasted text inside YAML, code fences or inline code.
      const content = editor.getValue();
      const cursor = editor.getCursor('from');
      const endCursor = editor.getCursor('to');
      const offsetOf = (line: number, ch: number) =>
        content.split('\n').slice(0, line).reduce((n, l) => n + l.length + 1, 0) + ch;
      const offset = offsetOf(cursor.line, cursor.ch);
      const endOffset = offsetOf(endCursor.line, endCursor.ch);
      const sentinel = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      const probe = content.slice(0, offset) + sentinel + content.slice(endOffset);
      const protectedResult = transformText(probe, file.path, this.app,
        { ...this.settings, automaticWiki: false }, { from: offset, to: offset + sentinel.length }, 'youtube');
      if (protectedResult.text === probe) return; // includes code/fenced/frontmatter
      event.preventDefault();
      editor.replaceSelection(embed);
    }));

    this.addCommand({
      id: 'convert-current-note', name: tr(this.settings, 'currentCommand'),
      editorCallback: (editor: Editor, view) => {
        const file = view.file;
        if (!file) return;
        const release = this.beginConversion();
        if (!release) return;
        try {
          const key = this.conversionKey();
          const before = editor.getValue();
          const preview = transformText(before, file.path, this.app, this.settings);
          if (!preview.changes) { release(); new Notice(tr(this.settings, 'noChanges')); return; }
          const plan = createPlan(file.path, before, preview);
          new ConfirmModal(this.app, tr(this.settings, 'currentTitle'),
            tr(this.settings, 'currentDescription', { count: preview.changes }),
            diffExamples(before, preview.text, this.settings), this.settings, async () => {
              try {
                const editors = this.editorsFor(file);
                if (view.file !== file || !this.planIsCurrent(file, plan, key) ||
                  editors.length !== 1 || editors[0] !== editor) {
                  new Notice(tr(this.settings, 'conversionStale')); return;
                }
                const current = editor.getValue();
                const output = checkedOutput(plan, current,
                  text => transformText(text, plan.path, this.app, this.settings));
                if (output === null) { new Notice(tr(this.settings, 'conversionStale')); return; }
                this.applyEditor(editor, current, output);
                new Notice(tr(this.settings, 'applied', { count: plan.changes }));
              } finally { release(); }
            }, release).open();
        } catch (error) {
          release();
          console.error('Linker: preview failed', error);
          new Notice(tr(this.settings, 'modalError'));
        }
      }
    });

    this.addCommand({
      id: 'convert-entire-vault', name: tr(this.settings, 'vaultCommand'),
      callback: async () => {
        const release = this.beginConversion();
        if (!release) return;
        try {
          const key = this.conversionKey();
          const settings = { ...this.settings, rules: { ...this.settings.rules } };
          const files = this.app.vault.getMarkdownFiles();
          const plans: { file: TFile; plan: ConversionPlan; example: string }[] = [];
          for (const file of files) {
            const path = file.path;
            const editors = this.editorsFor(file);
            const text = editors[0]?.getValue() ?? await this.app.vault.cachedRead(file);
            const preview = transformText(text, path, this.app, settings);
            if (preview.changes) plans.push({ file, plan: createPlan(path, text, preview),
              example: diffExamples(text, preview.text, settings, 1)[0] || '' });
          }
          if (key !== this.conversionKey()) { release(); new Notice(tr(this.settings, 'conversionStale')); return; }
          const total = plans.reduce((n, p) => n + p.plan.changes, 0);
          if (!total) { release(); new Notice(tr(this.settings, 'noChanges')); return; }
          new ConfirmModal(this.app, tr(this.settings, 'vaultTitle'),
            tr(this.settings, 'vaultDescription', { count: total, files: plans.length }),
            plans.map(p => `${p.plan.path} — ${p.plan.changes}; ${p.example}`), this.settings, async () => {
              let changed = 0, errors = 0, skipped = 0;
              try {
                for (const { file, plan } of plans) {
                  try {
                    if (!this.planIsCurrent(file, plan, key)) throw new StaleConversionError();
                    const editors = this.editorsFor(file);
                    if (editors.length > 1) throw new StaleConversionError();
                    const transform = (text: string) => transformText(text, plan.path, this.app, settings);
                    const editor = editors[0];
                    if (editor) {
                      const current = editor.getValue();
                      const output = checkedOutput(plan, current, transform);
                      if (output === null) throw new StaleConversionError();
                      this.applyEditor(editor, current, output);
                    } else {
                      await this.app.vault.process(file, data => {
                        // Recheck inside the atomic read/modify boundary.
                        if (!this.planIsCurrent(file, plan, key) || this.editorsFor(file).length)
                          throw new StaleConversionError();
                        const output = checkedOutput(plan, data, transform);
                        if (output === null) throw new StaleConversionError();
                        return output;
                      });
                    }
                    changed += plan.changes;
                  } catch (error) {
                    if (error instanceof StaleConversionError) skipped++;
                    else { errors++; console.error('Linker: failed on', plan.path, error); }
                  }
                }
                const detail = (errors ? tr(this.settings, 'vaultErrors', { count: errors }) : '') +
                  (skipped ? tr(this.settings, 'vaultSkipped', { count: skipped }) : '');
                new Notice(tr(this.settings, 'vaultApplied', { count: changed, errors: detail }), 8000);
              } finally { release(); }
            }, release).open();
        } catch (error) {
          release();
          console.error('Linker: preview failed', error);
          new Notice(tr(this.settings, 'modalError'));
        }
      }
    });
  }
  refreshExternalLinkViews(): void { this.refreshExternalLinks(); }
  async saveSettings(): Promise<void> { await this.saveData(this.settings); }
}

class LinkerSettingTab extends PluginSettingTab {
  private activeSection: 'general' | 'external' = 'general';
  constructor(app: App, private plugin: LinkerPlugin) { super(app, plugin); }
  display(): void {
    const { containerEl } = this;
    const t = (key: TranslationKey) => tr(this.plugin.settings, key);
    containerEl.empty();
    // Separate settings pages while preserving support for Obsidian 1.8.7+.
    new Setting(containerEl)
      .addButton(btn => {
        btn.setButtonText(t('tabGeneral'));
        if (this.activeSection === 'general') btn.setCta();
        btn.onClick(() => { this.activeSection = 'general'; this.display(); });
      })
      .addButton(btn => {
        btn.setButtonText(t('tabExternal'));
        if (this.activeSection === 'external') btn.setCta();
        btn.onClick(() => { this.activeSection = 'external'; this.display(); });
      });
    if (this.activeSection === 'external') {
      new Setting(containerEl).setName(t('externalEnabled')).setDesc(t('externalEnabledDesc'))
        .addToggle(toggle => toggle.setValue(this.plugin.settings.externalEnabled).onChange(async value => {
          this.plugin.settings.externalEnabled = value;
          this.plugin.refreshExternalLinkViews();
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl).setName(t('externalFormat')).setDesc(t('externalFormatDesc'))
        .addDropdown(dropdown => dropdown.addOptions({
          markdown: t('externalMarkdown'), wiki: t('externalWiki')
        }).setValue(this.plugin.settings.externalFormat).onChange(async value => {
          this.plugin.settings.externalFormat = value as ExternalFormat;
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl).setName(t('externalOpenMode')).setDesc(t('externalOpenModeDesc'))
        .addDropdown(dropdown => dropdown.addOptions({
          open: t('externalModeOpen'), reveal: t('externalModeReveal')
        }).setValue(this.plugin.settings.externalOpenMode).onChange(async value => {
          this.plugin.settings.externalOpenMode = value as ExternalOpenMode;
          await this.plugin.saveSettings();
        }));
      containerEl.createEl('p', { text: t('externalSettingsHint') });
      return;
    }
    new Setting(containerEl).setName(t('language')).setDesc(t('languageDesc'))
      .addDropdown(d => d.addOptions({
        auto: t('languageAuto'), en: t('languageEnglish'), ru: t('languageRussian'),
        es: t('languageSpanish'), 'zh-CN': t('languageChinese')
      }).setValue(this.plugin.settings.language).onChange(async (value) => {
        if (!['auto', 'en', 'ru', 'es', 'zh-CN'].includes(value)) return;
        this.plugin.settings.language = value as LanguagePreference;
        await this.plugin.saveSettings();
        this.display();
        new Notice(tr(this.plugin.settings, 'languageChanged'));
      }));
    new Setting(containerEl).setName(t('automaticWiki')).setDesc(t('automaticWikiDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.automaticWiki).onChange(async value => {
        this.plugin.settings.automaticWiki = value;
        await this.plugin.saveSettings();
      }));
    // Group the two related options using native Obsidian settings,
    // without decorative text prefixes or custom styling.
    new Setting(containerEl).setName('YouTube').setHeading();
    // Keep the automatic switch dependent without resetting its saved value.
    let setAutomaticYouTubeDisabled: (disabled: boolean) => void = () => {};
    new Setting(containerEl).setName(t('automaticYouTube')).setDesc(t('automaticYouTubeDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.automaticYouTube).onChange(async value => {
        this.plugin.settings.automaticYouTube = value;
        setAutomaticYouTubeDisabled(!value);
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName(t('pasteYouTube')).setDesc(t('pasteYouTubeDesc'))
      .addToggle(toggle => {
        setAutomaticYouTubeDisabled = disabled => { toggle.setDisabled(disabled); };
        toggle.setValue(this.plugin.settings.pasteYouTube)
          .setDisabled(!this.plugin.settings.automaticYouTube)
          .onChange(async value => {
            this.plugin.settings.pasteYouTube = value;
            await this.plugin.saveSettings();
          });
      });
    new Setting(containerEl).setName(t('fileRules')).setHeading();
    const labels: { cat: Category; name: TranslationKey; desc: string }[] = [
      { cat: 'markdown', name: 'markdown', desc: '.md, .markdown' },
      { cat: 'image', name: 'image', desc: EXTENSIONS.image.join(', ') },
      { cat: 'pdf', name: 'pdf', desc: '.pdf' },
      { cat: 'video', name: 'video', desc: EXTENSIONS.video.join(', ') },
      { cat: 'audio', name: 'audio', desc: EXTENSIONS.audio.join(', ') },
      { cat: 'other', name: 'other', desc: t('otherDesc') }
    ];
    for (const { cat, name, desc } of labels) {
      new Setting(containerEl).setName(t(name)).setDesc(desc)
        .addDropdown(d => d.addOptions({ link: t('link'), embed: t('embed') })
          .setValue(this.plugin.settings.rules[cat]).onChange(async value => {
            this.plugin.settings.rules[cat] = value as Behavior;
            await this.plugin.saveSettings();
          }));
    }
    new Setting(containerEl).setName(t('extraExtensions')).setHeading();
    new Setting(containerEl).setName(t('alwaysEmbed')).setDesc(t('alwaysEmbedDesc'))
      .addText(field => field.setPlaceholder('Epub, tif').setValue(this.plugin.settings.additionalEmbedExtensions)
        .onChange(async value => { this.plugin.settings.additionalEmbedExtensions = value; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t('alwaysLink')).setDesc(t('alwaysLinkDesc'))
      .addText(field => field.setPlaceholder('Zip, exe').setValue(this.plugin.settings.additionalLinkExtensions)
        .onChange(async value => { this.plugin.settings.additionalLinkExtensions = value; await this.plugin.saveSettings(); }));
    containerEl.createEl('p', { text: t('existingLinksHint') });
  }
}

/** Pure helpers exposed for automated regression tests. */
export const __test = { transformText, youtubeEmbed, inInlineCode, resolvedLocale, localeFromLanguage, tr, createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki, openExternalTarget, collectRenderableExternalLinks, getExternalEditorExtension, handleExternalAnchorClick, pickLocalPath };