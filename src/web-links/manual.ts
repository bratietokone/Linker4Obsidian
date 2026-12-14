import { editorInfoField, MarkdownView, Notice, type App, type Editor, type MarkdownFileInfo, type Plugin, type TFile } from 'obsidian';
import type { ViewUpdate } from '@codemirror/view';
import type { LinkerSettings } from '../settings/model';
import type { TranslationKey } from '../locales';
import { tr } from '../locales/translate';
import { collectLabeledWebLinks, collectWebLinks, type WebLinkCandidate, type LabeledWebLink } from './candidates';
import { formatWebLabel, formatWebLink } from './format';
import { titleRequestUrl } from './network-policy';

type Action = 'fetch' | 'refresh';
interface Target {
  action: Action;
  file: TFile;
  path: string;
  view: MarkdownView;
  editor: Editor;
  before: string;
  link: WebLinkCandidate | LabeledWebLink;
}
interface ActiveTarget extends Target { cancelled: boolean; }
interface TitleProvider { getTitle(url: string, fresh?: boolean): Promise<string | null>; }
const names: Record<Action, TranslationKey> = { fetch: 'fetchWebTitle', refresh: 'refreshWebTitle' };

/** Explicit editor actions share one request provider and a conservative
 * snapshot guard. Refresh changes only the label, not the destination or
 * optional Markdown title attribute. No work occurs on command availability. */
export class ManualWebTitleController {
  private active?: ActiveTarget;
  private disposed = false;
  private applying = false;

  constructor(private app: App, private settings: () => LinkerSettings,
    private titles: TitleProvider, private conversionBusy: () => boolean) {}

  get isApplying(): boolean { return this.applying; }

  dispose(): void { this.disposed = true; this.active = undefined; }

  private notify(key: TranslationKey): void {
    if (!this.disposed) new Notice(tr(this.settings(), key));
  }

  private sourceView(file: TFile, editor: Editor): MarkdownView | null {
    const matches = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
      .filter((view): view is MarkdownView => view instanceof MarkdownView && view.file === file);
    if (matches.length !== 1 || matches[0].editor !== editor || matches[0].getMode() !== 'source') return null;
    return matches[0];
  }

  private target(action: Action, editor: Editor, info: MarkdownFileInfo): Target | null {
    if (this.disposed || this.active || this.conversionBusy() || !info?.file ||
        info.file.extension !== 'md' || info.editor !== editor || editor.listSelections().length !== 1) return null;
    const file = info.file, path = file.path;
    if (this.app.vault.getAbstractFileByPath(path) !== file) return null;
    const view = this.sourceView(file, editor);
    if (!view) return null;
    const before = editor.getValue();
    const from = editor.posToOffset(editor.getCursor('from'));
    const to = editor.posToOffset(editor.getCursor('to'));
    const links = action === 'fetch' ? collectWebLinks(before) : collectLabeledWebLinks(before);
    const matches = links.filter(link => link.from <= from && link.to >= to && titleRequestUrl(link.url));
    return matches.length === 1 ? { action, file, path, view, editor, before, link: matches[0] } : null;
  }

  private current(target: Target): boolean {
    return !this.disposed && !this.conversionBusy() &&
      target.file.path === target.path &&
      this.app.vault.getAbstractFileByPath(target.path) === target.file &&
      this.sourceView(target.file, target.editor) === target.view &&
      target.editor.getValue() === target.before;
  }

  onUpdate(update: ViewUpdate): void {
    const active = this.active;
    if (!active || active.cancelled) return;
    const before = update.startState?.field(editorInfoField, false);
    const after = update.state.field(editorInfoField, false);
    if ((before?.editor === active.editor || after?.editor === active.editor) &&
        (update.docChanged || after?.file !== active.file || after?.editor !== active.editor)) {
      active.cancelled = true;
    }
  }

  private async run(target: Target): Promise<void> {
    if (this.active || !this.current(target)) { this.notify('webTitleStale'); return; }
    const job: ActiveTarget = { ...target, cancelled: false };
    this.active = job;
    try {
      const title = await this.titles.getTitle(job.link.url, job.action === 'refresh');
      if (this.disposed || this.active !== job) return;
      if (job.cancelled || !this.current(job)) { this.notify('webTitleStale'); return; }
      if (!title) { this.notify('webTitleFailed'); return; }
      const link = job.link;
      const labelOnly = job.action === 'refresh' && 'labelFrom' in link;
      const from = labelOnly ? link.labelFrom : link.from;
      const to = labelOnly ? link.labelTo : link.to;
      const text = labelOnly ? formatWebLabel(title) : formatWebLink(link.url, title);
      if (!text) { this.notify('webTitleFailed'); return; }
      if (job.before.slice(from, to) === text) { this.notify('noChanges'); return; }
      this.applying = true;
      try {
        job.editor.transaction({ changes: [{ from: job.editor.offsetToPos(from),
          to: job.editor.offsetToPos(to), text }] });
      } finally { this.applying = false; }
      this.notify('webTitleUpdated');
    } catch { this.notify('webTitleFailed'); }
    finally { if (this.active === job) this.active = undefined; }
  }

  register(plugin: Plugin): void {
    for (const action of ['fetch', 'refresh'] as const) {
      plugin.addCommand({
        id: action === 'fetch' ? 'fetch-web-title' : 'refresh-web-title',
        name: tr(this.settings(), names[action]),
        editorCheckCallback: (checking, editor, info) => {
          const target = this.target(action, editor, info);
          if (!target) return false;
          if (!checking) void this.run(target);
          return true;
        }
      });
    }
    plugin.registerEvent(this.app.workspace.on('editor-menu', (menu, editor, info) => {
      if (!this.settings().webTitleContextMenu) return;
      for (const action of ['fetch', 'refresh'] as const) {
        const target = this.target(action, editor, info);
        if (!target) continue;
        menu.addItem(item => item.setTitle(tr(this.settings(), names[action])).setIcon('link')
          .onClick(() => {
            if (this.settings().webTitleContextMenu) void this.run(target);
          }));
      }
    }));
  }
}
