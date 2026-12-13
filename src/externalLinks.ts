import { App, Editor, Modal, Notice, Setting } from 'obsidian';
import { pickLocalPath, openLocalPath, revealLocalPath } from './externalPlatform';
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from '@codemirror/view';
import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Reject URI control characters (including NUL) before accessing the filesystem. */
function invalidControlChars(text: string): boolean {
  return [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

export type ExternalFormat = 'markdown' | 'wiki';
export type ExternalOpenMode = 'open' | 'reveal';
export type ExternalKind = 'file' | 'directory';

export interface ExternalConfig {
  externalEnabled: boolean;
  externalFormat: ExternalFormat;
  externalOpenMode: ExternalOpenMode;
}

/** Only local absolute paths are accepted; remote hosts and other URI schemes are not. */
export function resolveExternalTarget(target: string): string | null {
  const value = target.trim();
  if (!value) return null;
  if (value.startsWith('external:')) {
    let candidate: string;
    try { candidate = decodeURIComponent(value.slice('external:'.length)); }
    catch { return null; }
    if (invalidControlChars(candidate) || /^(?:\\\\|\/\/)/.test(candidate)) return null;
    const normalized = path.normalize(candidate);
    return path.isAbsolute(normalized) ? normalized : null;
  }
  if (!/^file:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:' || (url.hostname && url.hostname !== 'localhost') ||
        url.search || url.hash) return null;
    const filename = fileURLToPath(url);
    if (invalidControlChars(filename) || /^(?:\\\\|\/\/)/.test(filename)) return null;
    return path.isAbsolute(filename) ? path.normalize(filename) : null;
  } catch { return null; }
}

export function isExternalWikiTarget(target: string): boolean {
  return target.startsWith('external:');
}

export function createExternalLink(absolutePath: string, label: string, format: ExternalFormat): string {
  const candidate = path.normalize(absolutePath.trim());
  if (!path.isAbsolute(candidate)) throw new Error('A local absolute path is required.');
  const fileName = path.basename(candidate) || candidate;
  const title = (label.trim() || fileName).replace(/[\r\n]/g, ' ').trim();
  if (format === 'markdown') {
    const safeLabel = title.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
    return '[' + safeLabel + '](<' + pathToFileURL(candidate).href + '>)';
  }
  // Encode Wiki delimiters and literal percent signs, preserving readable paths.
  const wikiPath = candidate.replace(/\\/g, '/').replace(/%/g, '%25')
    .replace(/\|/g, '%7C').replace(/\[/g, '%5B').replace(/\]/g, '%5D');
  const safeAlias = title.replace(/\|/g, '¦').replace(/\]/g, ')');
  return '[[external:' + wikiPath + '|' + safeAlias + ']]';
}

export function readExternalLinkFromWiki(value: string): { target: string; label: string } | null {
  if (!isExternalWikiTarget(value)) return null;
  const separator = value.indexOf('|');
  const target = separator < 0 ? value : value.slice(0, separator);
  const resolved = resolveExternalTarget(target);
  if (!resolved) return null;
  return { target, label: (separator < 0 ? path.basename(resolved) : value.slice(separator + 1)) || resolved };
}

export function isExecutablePath(filename: string): boolean {
  return /\.(exe|com|bat|cmd|ps1|sh|desktop|app|appimage|command|bin|msi|scr|jar|run|lnk|url|vbs|vbe|wsf|hta|reg|scpt|applescript)$/i.test(filename);
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

export async function openExternalTarget(target: string, mode: ExternalOpenMode, t: Translate): Promise<void> {
  const filename = resolveExternalTarget(target);
  if (!filename) { new Notice(t('externalInvalidPath')); return; }
  let isExecutable: boolean;
  try {
    const stat = await fs.promises.stat(filename);
    const realPath = await fs.promises.realpath(filename);
    isExecutable = isExecutablePath(filename) || isExecutablePath(realPath) ||
      (!stat.isDirectory() && process.platform !== 'win32' && (stat.mode & 0o111) !== 0);
  } catch {
    new Notice(t('externalMissing', { path: filename }));
    return;
  }
  try {
    if (mode === 'reveal' || isExecutable) await revealLocalPath(filename);
    else await openLocalPath(filename);
  } catch (error) {
    console.error('Linker: cannot open external file', error);
    new Notice(t('externalOpenFailed'));
  }
}

/** Dialog always permits entering a path, even if the native picker is unavailable. */
export class ExternalInsertModal extends Modal {
  private selectedPath = '';
  private displayName = '';
  private editedName = false;
  constructor(app: App, private editor: Editor, private kind: ExternalKind,
    private getFormat: () => ExternalFormat, private t: Translate) { super(app); }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: this.t(this.kind === 'file' ? 'externalInsertFile' : 'externalInsertFolder') });
    contentEl.createEl('p', { text: this.t('externalInsertHint') });
    let updatePath: (next: string) => void = () => {};
    let nameField: { setValue: (value: string) => unknown } | undefined;
    let pathField: { setValue: (value: string) => unknown } | undefined;
    new Setting(contentEl).setName(this.t('externalPath')).addText(input => {
      input.setPlaceholder(this.kind === 'file' ? '/home/user/Documents/report.pdf' : '/home/user/Projects')
        .setValue(this.selectedPath)
        .onChange(next => { this.selectedPath = next; if (!this.editedName) updatePath(next); });
      updatePath = next => {
        if (!this.editedName) {
          this.displayName = path.basename(next.replace(/[\\/]+$/, '')) || next;
          nameField?.setValue(this.displayName);
        }
      };
      // Keep a reference so the browse button updates this same input.
      pathField = input;
    });
    new Setting(contentEl).setName(this.t('externalDisplayName')).addText(input => {
      nameField = input;
      input.setPlaceholder(this.t('externalDisplayPlaceholder'))
        .onChange(value => {
          if (value !== this.displayName) this.editedName = true;
          this.displayName = value;
        });
    });
    new Setting(contentEl)
      .addButton(button => button.setButtonText(this.t('externalBrowse')).onClick(async () => {
        const selected = await pickLocalPath(this.kind);
        if (!selected) {
          new Notice(this.t('externalPickerFallback'));
          return;
        }
        this.selectedPath = selected;
        pathField?.setValue(selected);
        if (!this.editedName) updatePath(selected);
      }))
      .addButton(button => button.setButtonText(this.t('cancel')).onClick(() => this.close()))
      .addButton(button => button.setButtonText(this.t('externalInsert')).setCta().onClick(() => {
        try {
          const target = this.selectedPath.trim();
          const parsed = target.startsWith('file://') ? resolveExternalTarget(target) : target;
          if (!parsed || !path.isAbsolute(parsed)) {
            new Notice(this.t('externalInvalidPath'));
            return;
          }
          this.editor.replaceSelection(createExternalLink(parsed, this.displayName, this.getFormat()));
          this.close();
        } catch {
          new Notice(this.t('externalInvalidPath'));
        }
      }));
  }
  onClose(): void { this.contentEl.empty(); }
}

interface ExternalMatch { from: number; to: number; target: string; label: string; }

function collectLinks(text: string, offset: number): ExternalMatch[] {
  const result: ExternalMatch[] = [];
  // Embedded external links are deliberately not supported in this feature.
  const wiki = /(?<!!)\[\[(external:[^\]\r\n]+)\]\]/g;
  for (const match of text.matchAll(wiki)) {
    const parsed = readExternalLinkFromWiki(match[1]);
    if (parsed) result.push({ from: offset + match.index, to: offset + match.index + match[0].length, ...parsed });
  }
  const md = /\[([^\]\r\n]+)\]\(\s*(?:<(file:\/\/\/[^>\r\n]+)>|(file:\/\/\/[^\s)\r\n]+))\s*\)/gi;
  for (const match of text.matchAll(md)) {
    const target = match[2] || match[3];
    if (resolveExternalTarget(target)) {
      result.push({ from: offset + match.index, to: offset + match.index + match[0].length,
        target, label: match[1].replace(/\\\]/g, ']') });
    }
  }
  return result.sort((a, b) => a.from - b.from).filter((match, index, arr) =>
    index === 0 || match.from >= arr[index - 1].to);
}

/** Identify external links only in rendered prose, not code or comments. */
export function collectRenderableExternalLinks(text: string): ExternalMatch[] {
  const result: ExternalMatch[] = [];
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  let offset = 0;
  let frontmatter = false;
  let fence: { char: string; width: number } | null = null;
  let comment = false;
  for (let n = 0; n < lines.length; n++) {
    const sourceLine = lines[n];
    if (sourceLine === undefined) continue;
    const line = sourceLine.replace(/\r?\n$/, '');
    const trimmed = line.trim();
    if (n === 0 && (trimmed === '---' || trimmed === '+++')) {
      frontmatter = true;
      offset += sourceLine.length;
      continue;
    }
    if (frontmatter) {
      if (trimmed === '---' || trimmed === '+++' || trimmed === '...') frontmatter = false;
      offset += sourceLine.length;
      continue;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence.char && marker[1].length >= fence.width &&
          line.slice(marker[0].length).trim() === '') fence = null;
      offset += sourceLine.length;
      continue;
    }
    if (marker) {
      fence = { char: marker[1][0], width: marker[1].length };
      offset += sourceLine.length;
      continue;
    }
    let masked = '', inlineTicks = 0;
    for (let i = 0; i < line.length;) {
      if (comment) {
        const end = line.indexOf('-->', i);
        if (end === -1) { masked += ' '.repeat(line.length - i); break; }
        masked += ' '.repeat(end + 3 - i);
        i = end + 3;
        comment = false;
        continue;
      }
      if (!inlineTicks && line.startsWith('<!--', i)) {
        comment = true;
        continue;
      }
      if (line[i] === '`') {
        let end = i + 1;
        while (line[end] === '`') end++;
        const count = end - i;
        if (!inlineTicks) inlineTicks = count;
        else if (inlineTicks === count) inlineTicks = 0;
        masked += ' '.repeat(count);
        i = end;
        continue;
      }
      masked += inlineTicks ? ' ' : line[i];
      i++;
    }
    result.push(...collectLinks(masked, offset));
    offset += sourceLine.length;
  }
  return result;
}

export function getExternalEditorExtension(config: () => ExternalConfig, t: Translate) {
  const activeViews = new Set<EditorView>();
  // Replacing decorations belong to the editor state, not a view plugin:
  // other Obsidian live-preview widgets can overlap these same links. A
  // state-level provider lets CodeMirror reconcile all replacements together.
  const refreshEffect = StateEffect.define<void>();

  class ExternalLinkWidget extends WidgetType {
    constructor(private target: string, private label: string) { super(); }
    eq(other: ExternalLinkWidget): boolean { return this.target === other.target && this.label === other.label; }
    toDOM(): HTMLElement {
      const el = createSpan({ cls: 'cm-link cm-underline', text: this.label, title: this.target });
      el.setAttribute('role', 'link');
      el.tabIndex = 0;
      const open = (event: Event) => {
        if (!config().externalEnabled) return;
        event.preventDefault();
        event.stopPropagation();
        void openExternalTarget(this.target, config().externalOpenMode, t);
      };
      el.addEventListener('click', open);
      el.addEventListener('keydown', event => { if (event.key === 'Enter') open(event); });
      return el;
    }
  }

  const build = (state: EditorState): DecorationSet => {
    if (!config().externalEnabled) return Decoration.none;
    const source = state.doc.toString();
    if (!source.includes('external:') && !source.includes('file:///')) return Decoration.none;
    const cursor = state.selection.main.head;
    const decorations: Range<Decoration>[] = [];
    for (const link of collectRenderableExternalLinks(source)) {
      // Preserve direct editing when the caret enters a rendered link.
      if (cursor >= link.from - 1 && cursor <= link.to + 1) continue;
      decorations.push(Decoration.replace({
        widget: new ExternalLinkWidget(link.target, link.label)
      }).range(link.from, link.to));
    }
    return Decoration.set(decorations, true);
  };

  const field = StateField.define<DecorationSet>({
    create: build,
    update: (decorations, transaction) => {
      if (transaction.docChanged || transaction.selection ||
        transaction.effects.some(effect => effect.is(refreshEffect))) {
        return build(transaction.state);
      }
      return decorations;
    },
    provide: field => EditorView.decorations.from(field)
  });

  // Track only live editor views. Their decorations are owned by the StateField.
  const trackViews = ViewPlugin.fromClass(class {
    constructor(private view: EditorView) { activeViews.add(view); }
    destroy(): void { activeViews.delete(this.view); }
  });

  return {
    extension: [field, trackViews],
    refresh: () => {
      for (const view of activeViews) view.dispatch({ effects: refreshEffect.of(undefined) });
    }
  };
}

/** Intercepts only clearly identified external links; internal vault links are untouched. */
export function handleExternalAnchorClick(event: MouseEvent, config: ExternalConfig, t: Translate): boolean {
  if (!config.externalEnabled || event.defaultPrevented || event.button !== 0) return false;
  const element = event.target;
  if (!(element instanceof Element)) return false;
  if (!element.closest('.markdown-preview-view')) return false;
  const anchor = element.closest('a');
  if (!anchor) return false;
  const link = anchor.getAttribute('data-href') || anchor.getAttribute('href') || '';
  const target = link.startsWith('external:') ? link.split('|')[0] : link;
  if (!resolveExternalTarget(target)) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  void openExternalTarget(target, config.externalOpenMode, t);
  return true;
}

export const __externalTest = { collectLinks, pickLocalPath, collectRenderableExternalLinks };
