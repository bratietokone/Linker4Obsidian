import { type MarkdownView, Notice, type App, type Editor, type MarkdownFileInfo, type Plugin, type TFile } from 'obsidian';
import { uniqueSourceView } from '../../editor/source-view';
import type { LinkerSettings } from '../../settings/model';
import type { TranslationKey } from '../../locales';
import { tr } from '../../locales/translate';
import type { Span } from '../../editor/changes';
import { findCleanerTarget, planManualCleaning, type CleanerTarget } from './manual-plan';

interface Target {
  view: MarkdownView;
  file: TFile;
  path: string;
  editor: Editor;
  before: string;
  selection: Span;
  link: CleanerTarget;
}

/** On-demand, offline cleaning. No listeners rewrite notes automatically. */
export class ManualCleanerController {
  private disposed = false;
  private applying = false;

  constructor(private app: App, private settings: () => LinkerSettings,
    private conversionBusy: () => boolean) {}

  get isApplying(): boolean { return this.applying; }
  dispose(): void { this.disposed = true; }

  private notify(key: TranslationKey, params: Record<string, string | number> = {}): void {
    if (!this.disposed) new Notice(tr(this.settings(), key, params));
  }

  private selection(editor: Editor): Span | null {
    if (editor.listSelections().length !== 1) return null;
    return { from: editor.posToOffset(editor.getCursor('from')), to: editor.posToOffset(editor.getCursor('to')) };
  }

  private target(editor: Editor, info: MarkdownFileInfo): Target | null {
    if (this.disposed || this.applying || this.conversionBusy() || !this.settings().cleaner.enabled ||
        !info?.file || info.file.extension !== 'md' || info.editor !== editor) return null;
    const file = info.file, path = file.path;
    if (this.app.vault.getAbstractFileByPath(path) !== file) return null;
    const view = uniqueSourceView(this.app, file, editor);
    const selection = this.selection(editor);
    if (!view || !selection) return null;
    const before = editor.getValue();
    const link = findCleanerTarget(before, selection);
    return link ? { view, file, path, editor, before, selection, link } : null;
  }

  private current(target: Target): boolean {
    const selection = this.selection(target.editor);
    return !this.disposed && !this.applying && !this.conversionBusy() &&
      target.file.path === target.path &&
      this.app.vault.getAbstractFileByPath(target.path) === target.file &&
      uniqueSourceView(this.app, target.file, target.editor) === target.view &&
      target.editor.getValue() === target.before && selection !== null &&
      selection.from === target.selection.from && selection.to === target.selection.to;
  }

  private run(target: Target): void {
    if (this.disposed) return;
    if (!this.settings().cleaner.enabled) { this.notify('cleanerDisabled'); return; }
    try {
      if (!this.current(target)) { this.notify('cleanerStale'); return; }
      // A menu may have been open while rules or exclusions changed.
      const plan = planManualCleaning(target.before, target.link, this.settings().cleaner);
      switch (plan.status) {
        case 'disabled': this.notify('cleanerDisabled'); return;
        case 'stale': this.notify('cleanerStale'); return;
        case 'unchanged': this.notify('noChanges'); return;
        case 'excluded': this.notify('cleanerExcludedNotice'); return;
        case 'protected':
        case 'invalid': this.notify('cleanerProtectedNotice'); return;
        case 'cleaned': {
          const { from, to, insert } = plan.edit;
          this.applying = true;
          try {
            target.editor.transaction({ changes: [{ from: target.editor.offsetToPos(from),
              to: target.editor.offsetToPos(to), text: insert }] });
          } finally { this.applying = false; }
          this.notify('cleanerUpdated', { count: plan.removed.length });
          return;
        }
      }
    } catch { this.notify('cleanerFailed'); }
  }

  register(plugin: Plugin): void {
    plugin.addCommand({
      id: 'clean-web-link',
      name: tr(this.settings(), 'cleanWebLink'),
      editorCheckCallback: (checking, editor, info) => {
        const target = this.target(editor, info);
        if (!target) return false;
        if (!checking) this.run(target);
        return true;
      }
    });
    plugin.registerEvent(this.app.workspace.on('editor-menu', (menu, editor, info) => {
      const target = this.target(editor, info);
      if (!target) return;
      menu.addItem(item => item.setTitle(tr(this.settings(), 'cleanWebLink')).setIcon('link')
        .onClick(() => this.run(target)));
    }));
  }
}
