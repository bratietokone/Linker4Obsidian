import { Editor, MarkdownView, Notice, Plugin, TFile } from 'obsidian';
import { EditorView, ViewUpdate } from '@codemirror/view';
import { createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki,
  getExternalEditorExtension, handleExternalAnchorClick, ExternalInsertModal, openExternalTarget, collectRenderableExternalLinks } from './externalLinks';
import { pickLocalPath } from './externalPlatform';
import { normalizeSettings, type LinkerSettings } from './settings/model';
import { LinkerSettingTab } from './settings/tab';
import { transformText, inInlineCode } from './conversion/transform';
import { youtubeEmbed } from './youtube/embed';
import { ConfirmModal, diffExamples } from './conversion/confirmation';
import type { Span } from './editor/changes';
import { createPlan, checkedOutput, lineEdits, StaleConversionError, type ConversionPlan } from './conversion/plan';
import { localeFromLanguage, type TranslationKey } from './locales';
import { resolvedLocale, tr } from './locales/translate';

export default class LinkerPlugin extends Plugin {
  settings: LinkerSettings = normalizeSettings(null);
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
    const saved: unknown = await this.loadData();
    this.settings = normalizeSettings(saved);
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
        const lastLine = update.state.doc.lineAt(Math.min(toB, update.state.doc.length)).text;
        const wikiNearby = this.settings.automaticWiki &&
          [changedLine, lastLine, insertedText].some(text => text.includes('[[') && text.includes(']]'));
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
        // The master switch allows manual Ctrl+P conversion. This derived
        // configuration disables only *automatic* editor transformations.
        const autoSettings: LinkerSettings = {
          ...this.settings,
          automaticYouTube: this.settings.automaticYouTube && this.settings.pasteYouTube
        };
        const outcome = transformText(input, file.path, this.app, autoSettings, ranges);
        if (!outcome.edits.length) return;
        this.applying.add(view);
        try { view.dispatch({ changes: outcome.edits }); }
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

/** Pure helpers exposed for automated regression tests. */
export const __test = { normalizeSettings, transformText, youtubeEmbed, inInlineCode, resolvedLocale, localeFromLanguage, tr, createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki, openExternalTarget, collectRenderableExternalLinks, getExternalEditorExtension, handleExternalAnchorClick, pickLocalPath };