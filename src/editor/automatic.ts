import { editorInfoField, type App, type Editor, type MarkdownFileInfo, type Plugin } from 'obsidian';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import type { LinkerSettings } from '../settings/model';
import { transformText } from '../conversion/transform';
import { youtubeEmbed } from '../youtube/embed';
import type { Span } from './changes';
import type { WebTitlePasteController } from '../web-links/paste';
import { cleanerPasteExtension } from '../web-links/cleaner/paste-filter';
import { planPasteCleaning } from '../web-links/cleaner/paste-plan';
import type { ManualWebTitleController } from '../web-links/manual';

/** Owns automatic conversion listeners and per-editor reentrancy guards.
 * Listener lifetime is managed by the host plugin.
 */
export class AutomaticConversionController {
  private applying = new WeakSet<EditorView>();

  constructor(private app: App, private getSettings: () => LinkerSettings,
    private isManualApplying: () => boolean, private webPaste?: WebTitlePasteController,
    private webManual?: ManualWebTitleController) {}

  private get settings(): LinkerSettings { return this.getSettings(); }

  register(plugin: Plugin): void {
    plugin.registerEditorExtension(cleanerPasteExtension(this.app, () => this.settings.cleaner, this.isManualApplying));
    plugin.registerEditorExtension(EditorView.updateListener.of((update: ViewUpdate) => {
      this.webManual?.onUpdate(update);
      this.webPaste?.onUpdate(update);
      const autoYouTube = this.settings.automaticYouTube && this.settings.pasteYouTube;
      if (this.isManualApplying() || !update.docChanged || !(this.settings.automaticWiki || autoYouTube) ||
        this.applying.has(update.view) || !update.view.hasFocus) return;
      // Undo/redo must restore history, not immediately transform it again.
      if (update.transactions.some(tx => tx.isUserEvent('undo') || tx.isUserEvent('redo'))) return;
      // Obsidian supplies the originating editor's context, including split
      // panes and popouts. Never substitute a globally active file.
      const info = update.state.field(editorInfoField, false);
      const file = info?.file;
      if (!file || file.extension !== 'md') return;
      const path = file.path;
      const editor = info.editor;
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
        if (this.isManualApplying() || view.state.doc !== originalDoc || !view.hasFocus) return;
        const current = view.state.field(editorInfoField, false);
        // File objects are mutable on rename; compare the captured path too.
        if (current?.file !== file || file.path !== path || current.editor !== editor) return;
        const input = view.state.doc.toString();
        // Convert only links intersecting text just entered, not old links on
        // the same line or elsewhere in the note.
        // The master switch allows manual Ctrl+P conversion. This derived
        // configuration disables only *automatic* editor transformations.
        const autoSettings: LinkerSettings = {
          ...this.settings,
          automaticYouTube: this.settings.automaticYouTube && this.settings.pasteYouTube
        };
        const outcome = transformText(input, path, this.app, autoSettings, ranges);
        if (!outcome.edits.length) return;
        this.applying.add(view);
        try { view.dispatch({ changes: outcome.edits }); }
        finally { this.applying.delete(view); }
      });
    }));

    plugin.registerEvent(this.app.workspace.on('editor-paste', (event: ClipboardEvent, editor: Editor, info: MarkdownFileInfo) => {
      if (event.defaultPrevented || !this.settings.automaticYouTube || !this.settings.pasteYouTube) return;
      const clipboard = event.clipboardData;
      if (!clipboard || clipboard.files.length > 0) return;
      const text = clipboard.getData('text/plain').trim();
      if (!youtubeEmbed(text)) return;
      const file = info?.file;
      if (!file || file.extension !== 'md' || info.editor !== editor) return;
      // A single replacement cannot safely represent multiple selections.
      // Let Obsidian paste normally; the update listener handles exact ranges.
      if (editor.listSelections().length !== 1) return;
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
      // This early interception bypasses CodeMirror's ordinary paste transaction.
      // Apply the same complete-token cleanup to the would-be inserted URL.
      let url = text;
      if (!this.isManualApplying() && this.settings.cleaner.enabled && this.settings.cleaner.cleanOnPaste) {
        const proposed = content.slice(0, offset) + text + content.slice(endOffset);
        const edits = planPasteCleaning(proposed, [{ from: offset, to: offset + text.length }], this.settings.cleaner);
        if (edits.length === 1 && edits[0].from === offset && edits[0].to === offset + text.length) url = edits[0].insert;
      }
      const embed = youtubeEmbed(url);
      if (!embed) return; // paste normally when a custom rule makes embedding impossible
      event.preventDefault();
      editor.replaceSelection(embed);
    }));
  }
}
