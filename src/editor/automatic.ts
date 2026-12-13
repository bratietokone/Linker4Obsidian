import type { App, Editor, Plugin } from 'obsidian';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import type { LinkerSettings } from '../settings/model';
import { transformText } from '../conversion/transform';
import { youtubeEmbed } from '../youtube/embed';
import type { Span } from './changes';

/** Owns automatic conversion listeners and per-editor reentrancy guards.
 * Listener lifetime is managed by the host plugin.
 */
export class AutomaticConversionController {
  private applying = new WeakSet<EditorView>();

  constructor(private app: App, private getSettings: () => LinkerSettings,
    private isManualApplying: () => boolean) {}

  private get settings(): LinkerSettings { return this.getSettings(); }

  register(plugin: Plugin): void {
    plugin.registerEditorExtension(EditorView.updateListener.of((update: ViewUpdate) => {
      const autoYouTube = this.settings.automaticYouTube && this.settings.pasteYouTube;
      if (this.isManualApplying() || !update.docChanged || !(this.settings.automaticWiki || autoYouTube) ||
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

    plugin.registerEvent(this.app.workspace.on('editor-paste', (event: ClipboardEvent, editor: Editor) => {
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
  }
}
