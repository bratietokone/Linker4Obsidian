import { Notice, type App, type Editor, type MarkdownFileInfo, type Plugin } from 'obsidian';
import { uniqueSourceView } from '../../editor/source-view';
import type { LinkerSettings } from '../../settings/model';
import type { TranslationKey } from '../../locales';
import { tr } from '../../locales/translate';
import type { ConversionController } from '../../conversion/controller';
import type { CleanerSettings } from './settings';
import { planCleaningBatch, selectCleaningBatch } from './batch-plan';
import { CleanerCurrentModal } from './current-modal';

function ruleKey(settings: CleanerSettings): string {
  return JSON.stringify([settings.enabled, settings.disabledBuiltinIds, settings.excludedDomains, settings.customRules]);
}

/** Explicit source-note operation. No vault reads, requests or implicit
 * writes. Share the conversion lock and editor writer with other previews. */
export class CurrentCleanerController {
  private disposed = false;
  private modal?: CleanerCurrentModal;

  constructor(private app: App, private settings: () => LinkerSettings,
    private conversion: Pick<ConversionController, 'isBusy' | 'beginConversion' | 'applyEditor'>) {}

  dispose(): void { this.disposed = true; this.modal?.close(); }

  private notify(key: TranslationKey, params: Record<string, string | number> = {}): void {
    if (!this.disposed) new Notice(tr(this.settings(), key, params));
  }

  private open(editor: Editor, info: MarkdownFileInfo): void {
    const file = info.file;
    if (!file) return;
    const view = uniqueSourceView(this.app, file, editor);
    if (!view) return;
    const release = this.conversion.beginConversion();
    if (!release) return;
    try {
      const path = file.path, before = editor.getValue();
      const settings = this.settings().cleaner;
      const key = ruleKey(settings);
      const changes = planCleaningBatch(before, settings);
      if (!changes.length) { release(); this.notify('noChanges'); return; }
      const lines = changes.map(change => editor.offsetToPos(change.target.from).line + 1);
      const modal = new CleanerCurrentModal(this.app, this.settings(), path, changes, lines, selected => {
        if (this.disposed) return;
        try {
          const live = this.settings().cleaner;
          if (!live.enabled) { this.notify('cleanerDisabled'); return; }
          if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file ||
              uniqueSourceView(this.app, file, editor) !== view ||
              editor.getValue() !== before || ruleKey(live) !== key) {
            this.notify('cleanerCurrentStale'); return;
          }
          const chosen = selectCleaningBatch(before, live, changes, selected);
          if (!chosen?.length) { this.notify('cleanerCurrentStale'); return; }
          this.conversion.applyEditor(editor, { edits: chosen.map(change => change.edit) });
          this.notify('cleanerCurrentApplied', { count: chosen.length });
        } catch { this.notify('cleanerFailed'); }
      }, () => { this.modal = undefined; release(); });
      this.modal = modal;
      modal.open();
    } catch {
      release();
      this.modal?.close();
      this.notify('cleanerFailed');
    }
  }

  register(plugin: Plugin): void {
    plugin.addCommand({
      id: 'clean-current-note', name: tr(this.settings(), 'cleanerCurrentCommand'),
      editorCheckCallback: (checking, editor, info) => {
        const file = info.file;
        if (this.disposed || this.conversion.isBusy || !this.settings().cleaner.enabled ||
            !file || file.extension !== 'md' || info.editor !== editor ||
            this.app.vault.getAbstractFileByPath(file.path) !== file ||
            !uniqueSourceView(this.app, file, editor)) return false;
        if (!checking) this.open(editor, info);
        return true;
      }
    });
  }
}
