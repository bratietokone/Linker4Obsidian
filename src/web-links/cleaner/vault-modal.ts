import { Modal, Setting, type App, type ButtonComponent } from 'obsidian';
import type { TranslationKey } from '../../locales';
import { tr } from '../../locales/translate';
import type { LinkerSettings } from '../../settings/model';
import type { VaultScan, VaultSelection, VaultCleaningReport, CleaningIssue } from './vault-operation';
import { renderCleaningRow } from './preview-row';

const NOTES_PER_PAGE = 20;
const LINKS_PER_PAGE = 50;

/** Review the entire vault without rendering all links at once. The initial
 * selection is deliberately empty for the wider, non-global-undo operation. */
export class CleanerVaultModal extends Modal {
  closed = false;
  stopRequested = false;
  private settle?: (selection: VaultSelection | null) => void;
  private finishReport?: () => void;
  private progressEl?: HTMLElement;
  private selection = new Map<number, Set<number>>();
  private notePage = 0;
  private linkPage = 0;
  private detail: number | null = null;
  private query = '';

  constructor(app: App, private settings: LinkerSettings, private totalFiles: number) { super(app); }

  private t(key: TranslationKey, params: Record<string, string | number> = {}): string {
    return tr(this.settings, key, params);
  }

  onOpen(): void {
    this.contentEl.empty();
    this.contentEl.createEl('h2', { text: this.t('cleanerVaultTitle') });
    this.progressEl = this.contentEl.createEl('p');
    this.progress('cleanerVaultScanning', 0, this.totalFiles);
    new Setting(this.contentEl).addButton(btn => btn.setButtonText(this.t('cancel')).onClick(() => this.close()));
  }

  progress(key: 'cleanerVaultScanning' | 'cleanerVaultApplying', done: number, total: number): void {
    if (!this.closed && !this.stopRequested) this.progressEl?.setText(this.t(key, { done, total }));
  }

  choose(scan: VaultScan): Promise<VaultSelection | null> {
    if (this.closed) return Promise.resolve(null);
    return new Promise(resolve => {
      this.settle = resolve;
      this.renderReview(scan);
    });
  }

  private renderReview(scan: VaultScan): void {
    const { contentEl: el } = this;
    const { notes } = scan;
    el.empty();
    el.createEl('h2', { text: this.t('cleanerVaultTitle') });
    el.createEl('p', { text: this.t('cleanerVaultDescription') });
    el.createEl('p', { text: this.t('cleanerVaultUndoWarning'), cls: 'linker-cleaner-warning' });
    if (scan.issues.length)
      el.createEl('p', { text: this.t('cleanerVaultScanSkipped', { count: scan.issues.length }), cls: 'setting-item-description' });
    const summary = el.createEl('p', { cls: 'setting-item-description' });
    const total = notes.reduce((sum, note) => sum + note.changes.length, 0);
    const setNote = (index: number, enabled: boolean) => {
      if (enabled) this.selection.set(index, new Set(notes[index].changes.map((_, i) => i)));
      else this.selection.delete(index);
    };
    let update = () => {}, refresh = () => {};
    const detail = this.detail;
    if (detail === null) {
      new Setting(el)
        .addButton(btn => btn.setButtonText(this.t('cleanerVaultSelectAll')).onClick(() => {
          notes.forEach((_, i) => setNote(i, true)); refresh();
        }))
        .addButton(btn => btn.setButtonText(this.t('cleanerVaultDeselectAll')).onClick(() => {
          this.selection.clear(); refresh();
        }));
      new Setting(el).setName(this.t('cleanerVaultSearch')).addText(input => input
        .setValue(this.query).onChange(value => { this.query = value; this.notePage = 0; refresh(); }));
    } else {
      el.createEl('p', { text: notes[detail].path, cls: 'linker-cleaner-preview-url' });
      new Setting(el)
        .addButton(btn => btn.setButtonText(this.t('cleanerVaultBack')).onClick(() => {
          this.detail = null; this.renderReview(scan);
        }))
        .addButton(btn => btn.setButtonText(this.t('cleanerVaultSelectNote')).onClick(() => { setNote(detail, true); refresh(); }))
        .addButton(btn => btn.setButtonText(this.t('cleanerVaultDeselectNote')).onClick(() => { setNote(detail, false); refresh(); }));
    }
    const list = el.createDiv({ cls: 'linker-cleaner-batch-list' });
    let prev!: ButtonComponent, next!: ButtonComponent, apply!: ButtonComponent;
    const nav = new Setting(el).addButton(btn => {
      prev = btn.setButtonText(this.t('cleanerPrevious')).onClick(() => {
        if (detail === null) this.notePage--; else this.linkPage--;
        refresh();
      });
    }).addButton(btn => {
      next = btn.setButtonText(this.t('cleanerNext')).onClick(() => {
        if (detail === null) this.notePage++; else this.linkPage++;
        refresh();
      });
    });
    new Setting(el)
      .addButton(btn => btn.setButtonText(this.t('cancel')).onClick(() => this.close()))
      .addButton(btn => {
        apply = btn.setButtonText(this.t('apply')).setCta().onClick(() => {
          if (!this.settle || ![...this.selection.values()].some(set => set.size)) return;
          const selected = new Map([...this.selection].filter(([, set]) => set.size)
            .map(([index, set]) => [index, new Set(set)]));
          const resolve = this.settle; this.settle = undefined;
          this.startApplying(selected.size);
          resolve(selected);
        });
      });
    update = () => {
      const sets = [...this.selection.values()].filter(set => set.size > 0);
      const count = sets.reduce((sum, set) => sum + set.size, 0);
      summary.setText(this.t('cleanerVaultSelected', { count, total, files: sets.length, allFiles: notes.length }));
      apply.setDisabled(!count);
    };
    refresh = () => {
      list.empty();
      let page: number, pages: number;
      if (detail === null) {
        const query = this.query.trim().toLowerCase();
        const matches = notes.map((note, i) => ({ note, i })).filter(({ note }) => note.path.toLowerCase().includes(query));
        pages = Math.max(1, Math.ceil(matches.length / NOTES_PER_PAGE));
        page = this.notePage = Math.max(0, Math.min(this.notePage, pages - 1));
        if (!matches.length) list.createEl('p', { text: this.t('cleanerVaultNoMatches') });
        for (const { note, i } of matches.slice(page * NOTES_PER_PAGE, (page + 1) * NOTES_PER_PAGE)) {
          const selectedCount = this.selection.get(i)?.size ?? 0;
          const row = new Setting(list).setName(note.path)
            .setDesc(this.t('cleanerSelectedCount', { count: selectedCount, total: note.changes.length }));
          row.addButton(btn => btn.setButtonText(this.t('cleanerVaultReviewNote')).onClick(() => {
            this.detail = i; this.linkPage = 0; this.renderReview(scan);
          }));
          row.addToggle(toggle => toggle.setValue(selectedCount === note.changes.length).onChange(value => {
            setNote(i, value); refresh();
          }));
        }
      } else {
        const note = notes[detail];
        pages = Math.max(1, Math.ceil(note.changes.length / LINKS_PER_PAGE));
        page = this.linkPage = Math.max(0, Math.min(this.linkPage, pages - 1));
        for (let i = page * LINKS_PER_PAGE; i < Math.min((page + 1) * LINKS_PER_PAGE, note.changes.length); i++) {
          renderCleaningRow(list, this.settings, note.changes[i], note.lines[i], this.selection.get(detail)?.has(i) ?? false,
            value => {
              const set = this.selection.get(detail) ?? new Set<number>();
              if (value) set.add(i); else set.delete(i);
              if (set.size) this.selection.set(detail, set); else this.selection.delete(detail);
              update();
            });
        }
      }
      nav.setName(this.t('cleanerPage', { page: page + 1, total: pages }));
      prev.setDisabled(page === 0); next.setDisabled(page + 1 >= pages);
      update();
    };
    refresh();
  }

  private startApplying(total: number): void {
    const el = this.contentEl;
    el.empty();
    el.createEl('h2', { text: this.t('cleanerVaultTitle') });
    this.progressEl = el.createEl('p');
    this.progress('cleanerVaultApplying', 0, total);
    new Setting(el).addButton(btn => btn.setButtonText(this.t('cleanerVaultStop')).onClick(() => {
      this.stopRequested = true; btn.setDisabled(true);
      this.progressEl?.setText(this.t('cleanerVaultStopping'));
    }));
  }

  report(scan: VaultScan, report: VaultCleaningReport): Promise<void> {
    if (this.closed) return Promise.resolve();
    const el = this.contentEl;
    el.empty();
    el.createEl('h2', { text: this.t('cleanerVaultReport') });
    el.createEl('p', { text: this.t('cleanerVaultApplied', { links: report.links, files: report.files,
      skipped: report.issues.length, remaining: report.remaining }) });
    const list = el.createDiv({ cls: 'linker-cleaner-batch-list' });
    const append = (title: TranslationKey, issues: CleaningIssue[]) => {
      if (!issues.length) return;
      list.createEl('h3', { text: this.t(title, { count: issues.length }) });
      for (const issue of issues) list.createEl('p', {
        text: issue.path + ' — ' + this.t(issue.reason === 'stale' ? 'cleanerVaultStaleFile' : 'cleanerVaultErrorFile'),
        cls: 'linker-cleaner-preview-url'
      });
    };
    append('cleanerVaultScanSkipped', scan.issues);
    append('cleanerVaultApplySkipped', report.issues);
    return new Promise(resolve => {
      this.finishReport = resolve;
      new Setting(el).addButton(btn => btn.setButtonText(this.t('cleanerVaultClose')).setCta().onClick(() => this.close()));
    });
  }

  onClose(): void {
    this.closed = true;
    this.contentEl.empty();
    this.settle?.(null); this.settle = undefined;
    this.finishReport?.(); this.finishReport = undefined;
  }
}
