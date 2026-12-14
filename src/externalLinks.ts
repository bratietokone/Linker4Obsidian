import { App, Editor, Modal, Notice, Setting } from 'obsidian';
import { pickLocalPath } from './externalPlatform';
import { scanMarkdownDocument } from './markdown/protectedDocument';
import { onlyNeutralLineEdits } from './editor/neutral-edits';
import { createExternalLink, resolveExternalTarget, readExternalLinkFromWiki, type ExternalFormat, type ExternalKind, type ExternalConfig } from './external-links/paths';
import { openExternalTarget, type Translate } from './external-links/open';
export { createExternalLink, resolveExternalTarget, isExternalWikiTarget, readExternalLinkFromWiki, isExecutablePath, type ExternalFormat, type ExternalOpenMode, type ExternalKind, type ExternalConfig } from './external-links/paths';
export { openExternalTarget } from './external-links/open';
import { Decoration, DecorationSet, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { EditorState, Prec, StateEffect, StateField, type Range, type Text } from '@codemirror/state';
import * as path from 'node:path';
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
          const target = this.selectedPath;
          const parsed = /^file:\/\//i.test(target) ? resolveExternalTarget(target) : target;
          if (!parsed) {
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
  for (const { line, from, masked, block } of scanMarkdownDocument(text)) {
    if (block) continue;
    // Match original text, then reject anything crossing a masked region.
    // Matching masked text alone could synthesize a link across code/comments.
    for (const link of collectLinks(line, from)) {
      if (line.slice(link.from - from, link.to - from) !== masked.slice(link.from - from, link.to - from)) continue;
      const start = link.from - from;
      if (start > 0 && line[start - 1] === '\\') continue;
      result.push(link);
    }
  }
  return result;
}

export function getExternalEditorExtension(config: () => ExternalConfig, t: Translate) {
  const activeViews = new Set<EditorView>();
  // Replacing decorations belong to the editor state, not a view plugin:
  // other Obsidian live-preview widgets can overlap these same links. A
  // state-level provider lets CodeMirror reconcile all replacements together.
  const refreshEffect = StateEffect.define<void>();
  // CodeMirror documents are immutable. Reuse parsed ranges while the
  // document identity is unchanged, without retaining obsolete documents.
  const parsedLinks = new WeakMap<Text, ExternalMatch[]>();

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
    let links = parsedLinks.get(state.doc);
    if (!links) {
      const source = state.doc.toString();
      links = source.includes('external:') || source.includes('file:///')
        ? collectRenderableExternalLinks(source) : [];
      parsedLinks.set(state.doc, links);
    }
    if (!links.length) return Decoration.none;
    const cursor = state.selection.main.head;
    const decorations: Range<Decoration>[] = [];
    for (const link of links) {
      // Preserve direct editing when the caret enters a rendered link.
      if (cursor >= link.from - 1 && cursor <= link.to + 1) continue;
      // Start before non-inclusive syntax-hiding replacements at the same
      // offset. The entire link must be owned by one visible replacement.
      // Ranges are rebuilt/mapped explicitly and omitted near the cursor.
      decorations.push(Decoration.replace({
        inclusive: true,
        widget: new ExternalLinkWidget(link.target, link.label)
      }).range(link.from, link.to));
    }
    return Decoration.set(decorations, true);
  };

  const field = StateField.define<DecorationSet>({
    create: build,
    update: (decorations, transaction) => {
      if (transaction.docChanged && config().externalEnabled) {
        const previous = parsedLinks.get(transaction.startState.doc);
        if (previous && onlyNeutralLineEdits(transaction)) {
          // No link or Markdown protection boundary changed. Map every
          // cached range through the same transaction that changed the text.
          parsedLinks.set(transaction.newDoc, previous.map(link => ({
            ...link,
            from: transaction.changes.mapPos(link.from, 1),
            to: transaction.changes.mapPos(link.to, -1)
          })));
        }
      }
      if (transaction.docChanged || transaction.selection ||
        transaction.effects.some(effect => effect.is(refreshEffect))) {
        return build(transaction.state);
      }
      return decorations;
    },
    // Give whole-link replacements priority over overlapping native syntax
    // decorations when their boundary sides are equal.
    provide: field => Prec.highest(EditorView.decorations.from(field))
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
  // DOM constructors belong to their window. A popout's Element is not
  // necessarily an instance of the main window's Element constructor.
  const element = event.target as Element | null;
  if (!element || element.nodeType !== 1 || typeof element.closest !== 'function') return false;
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
