import { Modal, Setting, type App, type ButtonComponent } from 'obsidian';
import type { LinkerSettings } from '../../settings/model';
import { tr } from '../../locales/translate';
import type { CleaningChange } from './batch-plan';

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
    const { contentEl: el } = this;
    const t = (key: Parameters<typeof tr>[1], params = {}) => tr(this.settings, key, params);
    el.empty();
    el.createEl('h2', { text: t('cleanerCurrentTitle') });
    el.createEl('p', { text: this.path, cls: 'linker-cleaner-preview-url' });
    el.createEl('p', { text: t('cleanerCurrentDescription') });
    const summary = el.createEl('p', { cls: 'setting-item-description' });
    let renderPage = () => {};
    new Setting(el)
      .addButton(btn => btn.setButtonText(t('cleanerSelectAll')).onClick(() => {
        this.selected = new Set(this.changes.map((_, i) => i)); renderPage();
      }))
      .addButton(btn => btn.setButtonText(t('cleanerSelectNone')).onClick(() => {
        this.selected.clear(); renderPage();
      }));
    const list = el.createDiv({ cls: 'linker-cleaner-batch-list' });
    let prev!: ButtonComponent, next!: ButtonComponent, apply!: ButtonComponent;
    const pages = Math.ceil(this.changes.length / PAGE_SIZE);
    const nav = pages > 1 ? new Setting(el).addButton(btn => {
      prev = btn.setButtonText(t('cleanerPrevious')).onClick(() => {
        if (this.page > 0) { this.page--; renderPage(); }
      });
    }).addButton(btn => {
      next = btn.setButtonText(t('cleanerNext')).onClick(() => {
        if (this.page + 1 < pages) { this.page++; renderPage(); }
      });
    }) : undefined;
    new Setting(el)
      .addButton(btn => btn.setButtonText(t('cancel')).onClick(() => this.close()))
      .addButton(btn => {
        apply = btn.setButtonText(t('apply')).setCta().onClick(() => {
          if (this.finished || !this.selected.size) return;
          this.finished = true;
          try { this.apply(new Set(this.selected)); }
          finally { this.close(); }
        });
      });
    const updateSummary = () => {
      summary.setText(t('cleanerSelectedCount', { count: this.selected.size, total: this.changes.length }));
      apply.setDisabled(!this.selected.size);
    };
    renderPage = () => {
      list.empty();
      const start = this.page * PAGE_SIZE;
      for (let i = start; i < Math.min(start + PAGE_SIZE, this.changes.length); i++) {
        const { target, edit, removed } = this.changes[i];
        const setting = new Setting(list).setName(t('cleanerLine', { line: this.lines[i] }));
        setting.descEl.createDiv({ text: t('cleanerBefore', { url: target.url }), cls: 'linker-cleaner-preview-url' });
        setting.descEl.createDiv({ text: t('cleanerAfter', { url: edit.insert }), cls: 'linker-cleaner-preview-url' });
        setting.descEl.createDiv({ text: t('cleanerPreviewRemoved') + ': ' + removed.join(', ') });
        setting.addToggle(toggle => toggle.setValue(this.selected.has(i)).onChange(value => {
          if (value) this.selected.add(i); else this.selected.delete(i);
          updateSummary();
        }));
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
