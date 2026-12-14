import { MarkdownView, TFile, type App, type Plugin } from 'obsidian';
import type { LinkerSettings } from '../settings/model';
import { transformText } from './transform';

// Only files created during the enabled session may enter the queue.
// The quiet window absorbs immediate writes by importers; the deadline
// prevents a continuously modified file from remaining a "new" note forever.
const QUIET_MS = 750;
const MAX_WAIT_MS = 5000;
type Pending = { path: string; deadline: number; timer?: ReturnType<typeof setTimeout> };
class SkipNewNote extends Error {}

export class NewNoteController {
  private pending = new Map<TFile, Pending>();
  private ready = new Set<TFile>();
  private draining = false;
  private disposed = false;
  private epoch = 0;

  constructor(private app: App, private getSettings: () => LinkerSettings,
    private isManualBusy: () => boolean) {}

  register(plugin: Plugin): void {
    plugin.register(() => { this.disposed = true; this.clear(); });
    this.app.workspace.onLayoutReady(() => {
      if (this.disposed) return;
      plugin.registerEvent(this.app.vault.on('create', file => {
        if (!this.getSettings().processNewNotes || !(file instanceof TFile) || file.extension !== 'md') return;
        this.remove(file);
        const item: Pending = { path: file.path, deadline: Date.now() + MAX_WAIT_MS };
        this.pending.set(file, item);
        this.schedule(file, item);
      }));
      plugin.registerEvent(this.app.vault.on('modify', file => {
        // Never enqueue existing files from modify events.
        if (!(file instanceof TFile)) return;
        const item = this.pending.get(file);
        if (item && Date.now() < item.deadline) this.schedule(file, item);
      }));
      plugin.registerEvent(this.app.vault.on('rename', file => {
        if (file instanceof TFile) this.remove(file);
      }));
      plugin.registerEvent(this.app.vault.on('delete', file => {
        if (file instanceof TFile) this.remove(file);
      }));
    });
  }

  settingsChanged(): void {
    if (!this.getSettings().processNewNotes) this.clear();
  }

  private remove(file: TFile): void {
    const item = this.pending.get(file);
    if (item?.timer !== undefined) clearTimeout(item.timer);
    this.pending.delete(file);
    this.ready.delete(file);
  }

  private clear(): void {
    this.epoch++;
    for (const file of this.pending.keys()) this.remove(file);
  }

  private schedule(file: TFile, item: Pending): void {
    if (item.timer !== undefined) clearTimeout(item.timer);
    this.ready.delete(file);
    item.timer = setTimeout(() => {
      if (this.pending.get(file) !== item) return;
      this.ready.add(file);
      void this.drain();
    }, Math.max(0, Math.min(QUIET_MS, item.deadline - Date.now())));
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      for (const file of this.ready) {
        const item = this.pending.get(file);
        this.remove(file);
        if (item) await this.convert(file, item.path, this.epoch);
      }
    } finally { this.draining = false; }
  }

  private eligible(file: TFile, path: string, epoch: number): boolean {
    return !this.disposed && epoch === this.epoch && this.getSettings().processNewNotes &&
      !this.isManualBusy() && file.path === path && file.extension === 'md' &&
      this.app.vault.getAbstractFileByPath(path) === file &&
      !this.app.workspace.getLeavesOfType('markdown').some(leaf =>
        leaf.view instanceof MarkdownView && leaf.view.file === file);
  }

  private async convert(file: TFile, path: string, epoch: number): Promise<void> {
    if (!this.eligible(file, path, epoch)) return;
    try {
      await this.app.vault.process(file, text => {
        // Read and transform the latest contents inside Obsidian's write
        // boundary. Do not write unchanged files or overwrite open editors.
        if (!this.eligible(file, path, epoch)) throw new SkipNewNote();
        const settings = this.getSettings();
        const result = transformText(text, path, this.app, {
          ...settings, automaticYouTube: settings.automaticYouTube && settings.pasteYouTube
        });
        if (!result.changes) throw new SkipNewNote();
        return result.text;
      });
    } catch (error) {
      if (!(error instanceof SkipNewNote)) console.error('Linker: new note conversion failed');
    }
  }
}
