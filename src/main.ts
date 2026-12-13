import { Editor, Plugin } from 'obsidian';
import { EditorView, ViewUpdate } from '@codemirror/view';
import { createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki,
  getExternalEditorExtension, handleExternalAnchorClick, ExternalInsertModal, openExternalTarget, collectRenderableExternalLinks } from './externalLinks';
import { pickLocalPath } from './externalPlatform';
import { normalizeSettings, type LinkerSettings } from './settings/model';
import { LinkerSettingTab } from './settings/tab';
import { transformText, inInlineCode } from './conversion/transform';
import { youtubeEmbed } from './youtube/embed';
import { ConversionController } from './conversion/controller';
import type { Span } from './editor/changes';
import { localeFromLanguage, type TranslationKey } from './locales';
import { resolvedLocale, tr } from './locales/translate';

export default class LinkerPlugin extends Plugin {
  settings: LinkerSettings = normalizeSettings(null);
  private applying = new WeakSet<EditorView>();
  private refreshExternalLinks: () => void = () => {};

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    this.settings = normalizeSettings(saved);
    const conversion = new ConversionController(this.app, () => this.settings);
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
      if (conversion.isApplying || !update.docChanged || !(this.settings.automaticWiki || autoYouTube) ||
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

    conversion.registerCommands(this);
  }
  refreshExternalLinkViews(): void { this.refreshExternalLinks(); }
  async saveSettings(): Promise<void> { await this.saveData(this.settings); }
}

/** Pure helpers exposed for automated regression tests. */
export const __test = { normalizeSettings, transformText, youtubeEmbed, inInlineCode, resolvedLocale, localeFromLanguage, tr, createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki, openExternalTarget, collectRenderableExternalLinks, getExternalEditorExtension, handleExternalAnchorClick, pickLocalPath };