import { Notice, type App, type Plugin } from 'obsidian';
import type { ConversionController } from '../../conversion/controller';
import type { LinkerSettings } from '../../settings/model';
import type { TranslationKey } from '../../locales';
import { tr } from '../../locales/translate';
import { cleaningRuleKey, normalizeCleanerSettings } from './settings';
import { scanVaultCleaning, applyVaultCleaning } from './vault-operation';
import { CleanerVaultModal } from './vault-modal';

export class VaultCleanerController {
  private disposed = false;
  private modal?: CleanerVaultModal;

  constructor(private app: App, private settings: () => LinkerSettings,
    private conversion: Pick<ConversionController, 'isBusy' | 'beginConversion' | 'applyEditor'>) {}

  dispose(): void { this.disposed = true; this.modal?.close(); }

  private notify(key: TranslationKey, params: Record<string, string | number> = {}): void {
    if (!this.disposed) new Notice(tr(this.settings(), key, params));
  }

  private async open(): Promise<void> {
    const release = this.conversion.beginConversion();
    if (!release) return;
    let modal: CleanerVaultModal | undefined;
    let phase = 'prepare';
    try {
      const live = this.settings().cleaner;
      const key = cleaningRuleKey(live);
      const settings = normalizeCleanerSettings(live);
      const files = this.app.vault.getMarkdownFiles().slice().sort((a, b) => a.path.localeCompare(b.path));
      modal = new CleanerVaultModal(this.app, this.settings(), files.length);
      this.modal = modal;
      const active = modal;
      phase = 'open';
      if (!await active.openForScan() || this.disposed || active.isDismissed) return;
      phase = 'scan';
      const rulesCurrent = () => !this.disposed && cleaningRuleKey(this.settings().cleaner) === key;
      const current = () => rulesCurrent() && !active.isDismissed && !active.stopRequested;
      const scan = await scanVaultCleaning(this.app, files, settings, current,
        (done, total) => active.updateCleanerProgress('cleanerVaultScanning', done, total));
      if (this.disposed || active.isDismissed) return;
      if (!rulesCurrent()) { this.notify('cleanerVaultStaleRules'); return; }
      if (!scan.notes.length) {
        if (scan.issues.length) await active.report(scan, { files: 0, links: 0, issues: [], remaining: 0 });
        else this.notify('noChanges');
        return;
      }
      phase = 'review';
      const selection = await active.choose(scan);
      if (!selection || this.disposed || active.isDismissed) return;
      if (!rulesCurrent()) { this.notify('cleanerVaultStaleRules'); return; }
      phase = 'apply';
      const report = await applyVaultCleaning(this.app, scan.notes, selection, settings, current,
        (editor, edits) => this.conversion.applyEditor(editor, { edits }),
        (done, total) => active.updateCleanerProgress('cleanerVaultApplying', done, total));
      if (this.disposed) return;
      if (!rulesCurrent()) this.notify('cleanerVaultStaleRules');
      if (active.isDismissed) this.notify('cleanerVaultApplied', { links: report.links, files: report.files,
        skipped: report.issues.length, remaining: report.remaining });
      else { phase = 'report'; await active.report(scan, report); }
    } catch (error) {
      // Do not log note text, URLs or vault paths. Keep the failing stage
      // and error class visible for desktop diagnostics.
      console.error('Linker: vault cleaning failed during ' + phase, error instanceof Error ? error.name : 'Unknown error');
      this.notify('cleanerFailed');
    }
    finally {
      try { if (modal && !modal.isDismissed) modal.close(); }
      finally { this.modal = undefined; release(); }
    }
  }

  register(plugin: Plugin): void {
    plugin.addCommand({ id: 'clean-entire-vault', name: tr(this.settings(), 'cleanerVaultCommand'),
      checkCallback: checking => {
        if (this.disposed || this.conversion.isBusy || !this.settings().cleaner.enabled) return false;
        if (!checking) void this.open();
        return true;
      }
    });
  }
}
