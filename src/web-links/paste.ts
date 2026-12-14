import { editorInfoField, type App, type Editor, type TFile } from 'obsidian';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import type { LinkerSettings } from '../settings/model';
import type { Span } from '../editor/changes';
import { transformText } from '../conversion/transform';
import { youtubeEmbed } from '../youtube/embed';
import { collectWebLinks, type WebLinkCandidate } from './candidates';
import { formatWebLink } from './format';

interface PendingLink extends WebLinkCandidate {
  view: EditorView;
  file: TFile;
  path: string;
  editor: Editor;
  selectedLabel?: string;
}

interface TitleProvider { getTitle(url: string): Promise<string | null>; }

/** Coordinates opt-in paste enrichment independently from the network and
 * synchronous Wiki/YouTube conversion. The editor owns the inserted text. */
export class WebTitlePasteController {
  private pending = new Map<EditorView, Set<PendingLink>>();
  private queue: PendingLink[] = [];
  private running = 0;
  private scheduled = false;
  private disposed = false;

  constructor(private app: App, private settings: () => LinkerSettings,
    private titles: TitleProvider, private manualBusy: () => boolean) {}

  settingsChanged(): void {
    if (!this.settings().automaticWebTitles) {
      this.pending.clear();
      this.queue = [];
    }
  }

  dispose(): void {
    this.disposed = true;
    this.pending.clear();
    this.queue = [];
  }

  private remove(job: PendingLink): void {
    const jobs = this.pending.get(job.view);
    jobs?.delete(job);
    if (!jobs?.size) this.pending.delete(job.view);
  }

  private contextMatches(job: PendingLink): boolean {
    const view = job.view;
    const info = view.state.field(editorInfoField, false);
    return info?.file === job.file && info.editor === job.editor &&
      job.file.path === job.path && this.app.vault.getAbstractFileByPath(job.path) === job.file;
  }

  private willEmbed(text: string, job: WebLinkCandidate, path: string): boolean {
    const settings = this.settings();
    if (!settings.automaticYouTube || !settings.pasteYouTube || !youtubeEmbed(job.url)) return false;
    return transformText(text, path, this.app, settings, job, 'youtube').edits.length > 0;
  }

  private current(job: PendingLink): boolean {
    if (this.disposed || !this.settings().automaticWebTitles || this.manualBusy() ||
        !this.pending.get(job.view)?.has(job) || !job.view.dom.isConnected ||
        job.view.state.readOnly || !this.contextMatches(job)) return false;
    const doc = job.view.state.doc;
    if (doc.sliceString(job.from, job.to) !== job.source) return false;
    const text = doc.toString();
    // Check the whole syntactic token again: an adjacent edit could have
    // turned it into part of a URL, a labeled link or protected Markdown.
    return collectWebLinks(text, job).some(link =>
      link.from === job.from && link.to === job.to && link.source === job.source) &&
      !this.willEmbed(text, job, job.path);
  }

  onUpdate(update: ViewUpdate): void {
    if (this.disposed || !this.settings().automaticWebTitles) return;
    const jobs = this.pending.get(update.view);
    const history = update.transactions.some(tx => tx.isUserEvent('undo') || tx.isUserEvent('redo'));
    if (history) {
      this.pending.delete(update.view);
      return;
    }
    if (jobs) {
      for (const job of jobs) {
        if (!this.contextMatches(job)) { this.remove(job); continue; }
        if (!update.docChanged) continue;
        let touched = false;
        update.changes.iterChangedRanges((from, to) => {
          if (from < job.to && to > job.from) touched = true;
        });
        if (touched) { this.remove(job); continue; }
        job.from = update.changes.mapPos(job.from, 1);
        job.to = update.changes.mapPos(job.to, -1);
      }
    }
    if (this.manualBusy() || !update.docChanged || !update.view.hasFocus || update.state.readOnly) return;
    // Do not infer a paste from a changed document or from a URL typed
    // manually. Only CodeMirror's explicit paste annotation qualifies.
    const writes = update.transactions.filter(tx => tx.docChanged);
    if (!writes.length || !writes.every(tx => tx.isUserEvent('input.paste'))) return;
    const info = update.state.field(editorInfoField, false);
    const file = info?.file, editor = info?.editor;
    if (!file || file.extension !== 'md' || !editor) return;
    const ranges: Span[] = [];
    let label: { range: Span; text: string } | undefined;
    const selection = update.startState.selection.ranges;
    update.changes.iterChanges((fromA, toA, from, to, inserted) => {
      if (!inserted.length) return;
      ranges.push({ from, to });
      if (selection.length === 1 && selection[0].from === fromA &&
          selection[0].to === toA && fromA < toA) {
        const original = update.startState.doc.sliceString(fromA, toA);
        if (!/[\r\n]/.test(original) && original.trim())
          label = { range: { from, to }, text: original };
      }
    });
    if (!ranges.length) return;
    const text = update.state.doc.toString();
    for (const link of collectWebLinks(text, ranges)) {
      if (this.willEmbed(text, link, file.path)) continue;
      const selectedLabel = ranges.length === 1 && label &&
        text.slice(label.range.from, label.range.to).trim() === link.source ? label.text : undefined;
      const job: PendingLink = { ...link, view: update.view, file, path: file.path, editor, selectedLabel };
      let active = this.pending.get(update.view);
      if (!active) this.pending.set(update.view, active = new Set());
      active.add(job);
      this.queue.push(job);
    }
    // Never dispatch inside CodeMirror's update listener. Synchronous
    // conversion can run first; subsequent offsets are mapped on updates.
    this.schedule();
  }

  private schedule(): void {
    if (this.scheduled || this.disposed) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      while (!this.disposed && this.running < 3 && this.queue.length) {
        const job = this.queue.shift();
        if (!job) break;
        if (!this.current(job)) { this.remove(job); continue; }
        this.running++;
        void this.run(job);
      }
    });
  }

  private async run(job: PendingLink): Promise<void> {
    try {
      const title = job.selectedLabel ?? await this.titles.getTitle(job.url);
      if (!title || !this.current(job)) return;
      const replacement = formatWebLink(job.url, title);
      if (!replacement) return;
      this.remove(job);
      job.view.dispatch({ changes: { from: job.from, to: job.to, insert: replacement },
        userEvent: 'input.linker-title' });
    } catch {
      // Preserve the pasted URL on any failure, including a destroyed view.
    } finally {
      this.remove(job);
      this.running--;
      this.schedule();
    }
  }
}
