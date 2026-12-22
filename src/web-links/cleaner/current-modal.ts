import { Modal, Setting, type App, type ButtonComponent } from 'obsidian';
import type { LinkerSettings } from '../../settings/model';
import { tr } from '../../locales/translate';
import type { CleaningChange } from './batch-plan';
import { renderCleaningRow } from './preview-row';
import { cleanerLayout, renderCleanerNoteIdentity } from './preview-layout';

const PAGE_SIZE = 50;

/** A local, selectable preview. All URLs are rendered as ordinary text.
 * Limit DOM size even for a long imported note. */
export class CleanerCurrentModal extends Modal {
  private selected: Set<number>;
  private page = 0;
  private finished = false;

  constructor(app: App, private settings: LinkerSettings, private path: string,
    private changes: readonly CleaningChange[], private lines: readonly number[],
    private apply: (selected: ReadonlySet<number>) => void, private dismiss: () => void) {
    super(app);
    this.selected = new Set(changes.map((_, index) => index));
  }

  onOpen(): void {
    const t = (key: Parameters<typeof tr>[1], params = {}) => tr(this.settings, key, params);
    const { header, list, footer } = cleanerLayout(this, t('cleanerCurrentTitle'));
    header.addClass('linker-cleaner-selection-header');
    renderCleanerNoteIdentity(header, this.path);
    header.createEl('p', { text: t('cleanerCurrentDescription') });
    const toolbar = header.createDiv({ cls: 'linker-cleaner-toolbar' });
    const summary = toolbar.createEl('p', { cls: 'linker-cleaner-summary' });
    let renderPage = () => {};
    let selectAll!: ButtonComponent, selectNone!: ButtonComponent;
    new Setting(toolbar)
      .addButton(btn => {
        selectAll = btn.setButtonText(t('cleanerSelectAll')).onClick(() => {
          this.selected = new Set(this.changes.map((_, i) => i)); renderPage();
        });
      })
      .addButton(btn => {
        selectNone = btn.setButtonText(t('cleanerSelectNone')).onClick(() => {
          this.selected.clear(); renderPage();
        });
      });
    let prev!: ButtonComponent, next!: ButtonComponent, apply!: ButtonComponent;
    const pages = Math.ceil(this.changes.length / PAGE_SIZE);
    const nav = pages > 1 ? new Setting(footer).addButton(btn => {
      prev = btn.setButtonText(t('cleanerPrevious')).onClick(() => {
        if (this.page > 0) { this.page--; list.scrollTop = 0; renderPage(); }
      });
    }).addButton(btn => {
      next = btn.setButtonText(t('cleanerNext')).onClick(() => {
        if (this.page + 1 < pages) { this.page++; list.scrollTop = 0; renderPage(); }
      });
    }) : undefined;
    new Setting(footer)
      .addButton(btn => {
        apply = btn.setButtonText(t('apply')).setCta().onClick(() => {
          if (this.finished || !this.selected.size) return;
          this.finished = true;
          try { this.apply(new Set(this.selected)); }
          finally { this.close(); }
        });
      })
      .addButton(btn => btn.setButtonText(t('cancel')).onClick(() => this.close()));
    const updateSummary = () => {
      summary.setText(t('cleanerLinksSelected', { count: this.selected.size, total: this.changes.length }));
      apply.setDisabled(!this.selected.size);
      selectAll.setDisabled(this.selected.size === this.changes.length);
      selectNone.setDisabled(!this.selected.size);
    };
    renderPage = () => {
      list.empty();
      const start = this.page * PAGE_SIZE;
      for (let i = start; i < Math.min(start + PAGE_SIZE, this.changes.length); i++) {
        renderCleaningRow(list, this.settings, this.changes[i], this.lines[i], this.selected.has(i), value => {
          if (value) this.selected.add(i); else this.selected.delete(i);
          updateSummary();
        });
      }
      if (nav) {
        nav.setName(t('cleanerPage', { page: this.page + 1, total: pages }));
        prev.setDisabled(this.page === 0);
        next.setDisabled(this.page + 1 >= pages);
      }
      updateSummary();
    };
    renderPage();
  }

  onClose(): void {
    this.finished = true;
    this.contentEl.empty();
    this.dismiss();
  }
}
