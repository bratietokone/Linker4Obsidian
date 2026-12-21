import { Modal, Setting, type App, type ButtonComponent } from 'obsidian';
import type { TranslationKey } from '../../locales';
import { tr } from '../../locales/translate';
import type { LinkerSettings } from '../../settings/model';
import type { VaultScan, VaultSelection, VaultCleaningReport, CleaningIssue } from './vault-operation';
import { renderCleaningRow } from './preview-row';
import { addCleanerCheckbox, cleanerLayout } from './preview-layout';

const NOTES_PER_PAGE = 20;
const LINKS_PER_PAGE = 50;

/** Review the entire vault without rendering all links at once. The initial
 * selection is deliberately empty for the wider, non-global-undo operation. */
export class CleanerVaultModal extends Modal {
  isDismissed = false;
  stopRequested = false;
  private settle?: (selection: VaultSelection | null) => void;
  private finishReport?: () => void;
  private progressEl?: HTMLElement;
  private scanOpened?: (ready: boolean) => void;
  private scanOpeningFailed?: (error: unknown) => void;
  private selectedLinksByNote = new Map<number, Set<number>>();
  private notePage = 0;
  private noteScroll = 0;
  private confirmedNoteCount = 0;
  private query = '';

  constructor(app: App, private settings: LinkerSettings, private totalFiles: number) { super(app); }

  private translateCleaner(key: TranslationKey, params: Record<string, string | number> = {}): string {
    return tr(this.settings, key, params);
  }

  /** Wait for the host lifecycle event before scanning; even a deferred
   * onOpen must never overwrite a review rendered by an earlier scan. */
  openForScan(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      this.scanOpened = resolve;
      this.scanOpeningFailed = reject;
      try { this.open(); }
      catch (error) {
        this.scanOpened = undefined;
        this.scanOpeningFailed = undefined;
        reject(error);
      }
    });
  }

  onOpen(): void {
    if (this.isDismissed) return;
    try {
      const { list, footer } = cleanerLayout(this, this.translateCleaner('cleanerVaultTitle'));
      this.progressEl = list.createEl('p');
      this.updateCleanerProgress('cleanerVaultScanning', 0, this.totalFiles);
      new Setting(footer).addButton(btn => btn.setButtonText(this.translateCleaner('cancel')).onClick(() => this.close()));
      this.scanOpened?.(true);
    } catch (error) {
      this.scanOpeningFailed?.(error);
    } finally {
      this.scanOpened = undefined;
      this.scanOpeningFailed = undefined;
    }
  }

  updateCleanerProgress(key: 'cleanerVaultScanning' | 'cleanerVaultApplying', done: number, total: number): void {
    if (!this.isDismissed && !this.stopRequested) this.progressEl?.setText(this.translateCleaner(key, { done, total }));
  }

  choose(scan: VaultScan): Promise<VaultSelection | null> {
    if (this.isDismissed) return Promise.resolve(null);
    return new Promise(resolve => {
      this.settle = resolve;
      this.renderReview(scan);
    });
  }

  private renderReview(scan: VaultScan): void {
    const { header, list, footer } = cleanerLayout(this, this.translateCleaner('cleanerVaultTitle'));
    const { notes } = scan;
    header.createEl('p', { text: this.translateCleaner('cleanerVaultDescription') });
    if (scan.issues.length)
      header.createEl('p', { text: this.translateCleaner('cleanerVaultScanSkipped', { count: scan.issues.length }), cls: 'setting-item-description' });
    const summary = header.createEl('p', { cls: 'setting-item-description' });
    const total = notes.reduce((sum, note) => sum + note.changes.length, 0);
    const setNote = (index: number, enabled: boolean) => {
      if (enabled) this.selectedLinksByNote.set(index, new Set(notes[index].changes.map((_, i) => i)));
      else this.selectedLinksByNote.delete(index);
    };
    let refresh = () => {};
    new Setting(header).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultSelectAll')).onClick(() => {
      notes.forEach((_, i) => setNote(i, true)); refresh();
    })).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultDeselectAll')).onClick(() => {
      this.selectedLinksByNote.clear(); refresh();
    }));
    new Setting(header).setName(this.translateCleaner('cleanerVaultSearch')).addText(input => input
      .setValue(this.query).onChange(value => { this.query = value; this.notePage = 0; list.scrollTop = 0; refresh(); }));
    const navigation = this.pagination(footer, () => { this.notePage--; list.scrollTop = 0; refresh(); },
      () => { this.notePage++; list.scrollTop = 0; refresh(); });
    let proceed!: ButtonComponent;
    new Setting(footer)
      .addButton(btn => btn.setButtonText(this.translateCleaner('cancel')).onClick(() => this.close()))
      .addButton(btn => {
        proceed = btn.setButtonText(this.translateCleaner('cleanerVaultContinue')).setCta().onClick(() => {
          if (!this.settle || !this.selectedLinksByNote.size) return;
          this.noteScroll = list.scrollTop;
          this.renderConfirmation(scan);
        });
      });
    const update = () => {
      const sets = [...this.selectedLinksByNote.values()].filter(set => set.size);
      const count = sets.reduce((sum, set) => sum + set.size, 0);
      summary.setText(this.translateCleaner('cleanerVaultSelected', { count, total, files: sets.length, allFiles: notes.length }));
      proceed.setDisabled(!count);
    };
    refresh = () => {
      list.empty();
      const query = this.query.trim().toLowerCase();
      const matches = notes.map((note, i) => ({ note, i })).filter(({ note }) => note.path.toLowerCase().includes(query));
      const pages = Math.max(1, Math.ceil(matches.length / NOTES_PER_PAGE));
      const page = this.notePage = Math.max(0, Math.min(this.notePage, pages - 1));
      if (!matches.length) list.createEl('p', { text: this.translateCleaner('cleanerVaultNoMatches') });
      for (const { note, i } of matches.slice(page * NOTES_PER_PAGE, (page + 1) * NOTES_PER_PAGE)) {
        const selectedCount = this.selectedLinksByNote.get(i)?.size ?? 0;
        const row = new Setting(list).setName(note.path)
          .setDesc(this.translateCleaner('cleanerSelectedCount', { count: selectedCount, total: note.changes.length }));
        row.addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultReviewNote')).onClick(() => {
          this.noteScroll = list.scrollTop;
          this.renderDetail(scan, i);
        }));
        addCleanerCheckbox(row, note.path, selectedCount === note.changes.length,
          selectedCount > 0 && selectedCount < note.changes.length, value => {
            setNote(i, value);
            row.setDesc(this.translateCleaner('cleanerSelectedCount', { count: value ? note.changes.length : 0, total: note.changes.length }));
            update();
          });
      }
      navigation(page, pages);
      update();
    };
    refresh();
    list.scrollTop = this.noteScroll;
  }

  /** Edits to the selection are a local draft, never file writes. Back and
   * Confirm keep the draft; Cancel selection discards just this note's draft. */
  private renderDetail(scan: VaultScan, index: number): void {
    const note = scan.notes[index];
    const draft = new Set(this.selectedLinksByNote.get(index));
    const { header, list, footer } = cleanerLayout(this, this.translateCleaner('cleanerVaultTitle'));
    const back = (keep: boolean) => {
      if (keep) {
        if (draft.size) this.selectedLinksByNote.set(index, new Set(draft));
        else this.selectedLinksByNote.delete(index);
      }
      this.renderReview(scan);
    };
    new Setting(header).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultBack')).onClick(() => back(true)))
      .settingEl.addClass('linker-cleaner-back');
    header.createEl('h3', { text: note.path, cls: 'linker-cleaner-preview-url' });
    const summary = header.createEl('p', { cls: 'setting-item-description' });
    let refresh = () => {};
    new Setting(header).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerSelectAll')).onClick(() => {
      note.changes.forEach((_, i) => draft.add(i)); refresh();
    })).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerSelectNone')).onClick(() => {
      draft.clear(); refresh();
    }));
    let page = 0;
    const pages = Math.max(1, Math.ceil(note.changes.length / LINKS_PER_PAGE));
    const navigation = this.pagination(footer, () => { page--; list.scrollTop = 0; refresh(); },
      () => { page++; list.scrollTop = 0; refresh(); });
    new Setting(footer)
      .addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultCancelSelection')).onClick(() => back(false)))
      .addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultConfirmSelection')).setCta().onClick(() => back(true)));
    const update = () => summary.setText(this.translateCleaner('cleanerSelectedCount', { count: draft.size, total: note.changes.length }));
    refresh = () => {
      page = Math.max(0, Math.min(page, pages - 1));
      list.empty();
      for (let i = page * LINKS_PER_PAGE; i < Math.min((page + 1) * LINKS_PER_PAGE, note.changes.length); i++) {
        renderCleaningRow(list, this.settings, note.changes[i], note.lines[i], draft.has(i), value => {
          if (value) draft.add(i); else draft.delete(i);
          update();
        });
      }
      navigation(page, pages);
      update();
    };
    refresh();
  }

  private pagination(footer: HTMLElement, previous: () => void, next: () => void): (page: number, pages: number) => void {
    let prev!: ButtonComponent, following!: ButtonComponent;
    const nav = new Setting(footer).addButton(btn => {
      prev = btn.setButtonText(this.translateCleaner('cleanerPrevious')).onClick(previous);
    }).addButton(btn => {
      following = btn.setButtonText(this.translateCleaner('cleanerNext')).onClick(next);
    });
    return (page, pages) => {
      nav.settingEl.hidden = pages <= 1;
      nav.setName(this.translateCleaner('cleanerPage', { page: page + 1, total: pages }));
      prev.setDisabled(page === 0);
      following.setDisabled(page + 1 >= pages);
    };
  }

  private renderConfirmation(scan: VaultScan): void {
    const selected = new Map([...this.selectedLinksByNote].filter(([, set]) => set.size)
      .map(([index, set]) => [index, new Set(set)]));
    if (!selected.size) { this.renderReview(scan); return; }
    const count = [...selected.values()].reduce((sum, set) => sum + set.size, 0);
    const { list, footer } = cleanerLayout(this, this.translateCleaner('cleanerVaultConfirmTitle'));
    this.metric(list, 'cleanerVaultSelectedNotes', selected.size);
    this.metric(list, 'cleanerVaultSelectedLinks', count);
    list.createEl('p', { text: this.translateCleaner('cleanerVaultUndoWarning'), cls: 'linker-cleaner-warning' });
    new Setting(footer)
      .addButton(btn => btn.setButtonText(this.translateCleaner('cancel')).onClick(() => this.close()))
      .addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultBack')).onClick(() => this.renderReview(scan)))
      .addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultCleanCount', { count })).setCta().onClick(() => {
        const resolve = this.settle;
        if (!resolve) return;
        try {
          this.startApplying(selected.size);
          this.confirmedNoteCount = selected.size;
          this.settle = undefined;
          resolve(selected);
        } catch { this.close(); }
      }));
  }

  private metric(list: HTMLElement, key: TranslationKey, count: number): void {
    const item = list.createDiv({ cls: 'linker-cleaner-metric' });
    item.createSpan({ text: this.translateCleaner(key) });
    item.createEl('strong', { text: String(count) });
  }

  private startApplying(total: number): void {
    const { list, footer } = cleanerLayout(this, this.translateCleaner('cleanerVaultTitle'));
    this.progressEl = list.createEl('p');
    this.updateCleanerProgress('cleanerVaultApplying', 0, total);
    new Setting(footer).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultStop')).onClick(() => {
      this.stopRequested = true; btn.setDisabled(true);
      this.progressEl?.setText(this.translateCleaner('cleanerVaultStopping'));
    }));
  }

  report(scan: VaultScan, report: VaultCleaningReport): Promise<void> {
    if (this.isDismissed) return Promise.resolve();
    const { list, footer } = cleanerLayout(this, this.translateCleaner('cleanerVaultReport'));
    this.metric(list, 'cleanerVaultCleanedLinks', report.links);
    this.metric(list, 'cleanerVaultCleanedNotes', report.files);
    this.metric(list, 'cleanerVaultFailedNotes', report.issues.length);
    this.metric(list, 'cleanerVaultRemainingNotes', report.remaining);
    this.metric(list, 'cleanerVaultUnselectedNotes', Math.max(0, scan.notes.length - this.confirmedNoteCount));
    const append = (title: TranslationKey, issues: CleaningIssue[]) => {
      if (!issues.length) return;
      list.createEl('h3', { text: this.translateCleaner(title, { count: issues.length }) });
      for (const issue of issues) list.createEl('p', {
        text: issue.path + ' — ' + this.translateCleaner(issue.reason === 'stale' ? 'cleanerVaultStaleFile' : 'cleanerVaultErrorFile'),
        cls: 'linker-cleaner-preview-url'
      });
    };
    append('cleanerVaultScanSkipped', scan.issues);
    append('cleanerVaultApplySkipped', report.issues);
    return new Promise(resolve => {
      this.finishReport = resolve;
      new Setting(footer).addButton(btn => btn.setButtonText(this.translateCleaner('cleanerVaultClose')).setCta().onClick(() => this.close()));
    });
  }

  onClose(): void {
    this.isDismissed = true;
    this.scanOpened?.(false);
    this.scanOpened = undefined;
    this.scanOpeningFailed = undefined;
    this.contentEl.empty();
    this.settle?.(null); this.settle = undefined;
    this.finishReport?.(); this.finishReport = undefined;
  }
}
