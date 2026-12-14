import { App, Modal, Setting } from 'obsidian';
import type { LinkerSettings } from '../settings/model';
import type { TranslationKey } from '../locales';
import { tr } from '../locales/translate';
import { resolveCurrentTitles, type CurrentCategories, type CurrentOptions,
  type CurrentSelection, type CurrentTitleProvider } from './current-web-plan';

const categoryText: Record<keyof CurrentCategories, { name: TranslationKey; description: TranslationKey }> = {
  wiki: { name: 'currentCategoryWiki', description: 'currentCategoryWikiDesc' },
  youtube: { name: 'currentCategoryYouTube', description: 'currentCategoryYouTubeDesc' },
  web: { name: 'currentCategoryWeb', description: 'currentCategoryWebDesc' }
};

/** Selection and progress are one modal, so Escape/Cancel also stops
 * dispatching queued lookups. The final confirmation is a separate step. */
export class CurrentWebModal extends Modal {
  private settled = false;
  private running = false;
  private finish?: (result: CurrentSelection | null) => void;
  private selected: CurrentCategories;

  constructor(app: App, private settings: LinkerSettings, private options: CurrentOptions,
    private titles: CurrentTitleProvider, private current: () => boolean) {
    super(app);
    this.selected = { wiki: options.counts.wiki > 0, youtube: options.counts.youtube > 0,
      web: options.counts.web > 0 };
  }

  choose(): Promise<CurrentSelection | null> {
    return new Promise(resolve => {
      this.finish = resolve;
      this.open();
    });
  }

  private settle(value: CurrentSelection | null): void {
    if (this.settled) return;
    this.settled = true;
    this.finish?.(value);
    this.finish = undefined;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: tr(this.settings, 'currentCategoriesTitle') });
    contentEl.createEl('p', { text: tr(this.settings, 'currentCategoriesIntro') });
    let updateButton = () => {};
    for (const key of ['wiki', 'youtube', 'web'] as const) {
      if (!this.options.counts[key]) continue;
      const category = categoryText[key];
      new Setting(contentEl)
        .setName(tr(this.settings, 'currentCategoryCount', {
          name: tr(this.settings, category.name), count: this.options.counts[key]
        }))
        .setDesc(tr(this.settings, category.description))
        .addToggle(toggle => toggle.setValue(this.selected[key]).onChange(value => {
          this.selected[key] = value;
          updateButton();
        }));
    }
    if (this.options.counts.web)
      contentEl.createEl('p', { text: tr(this.settings, 'currentNetworkConsent'), cls: 'setting-item-description' });
    new Setting(contentEl)
      .addButton(btn => btn.setButtonText(tr(this.settings, 'cancel')).onClick(() => this.close()))
      .addButton(btn => {
        btn.setButtonText(tr(this.settings, 'currentContinue')).setCta().onClick(() => { void this.prepare(); });
        updateButton = () => { btn.setDisabled(!Object.values(this.selected).some(Boolean)); };
        updateButton();
      });
  }

  private async prepare(): Promise<void> {
    if (this.running || this.settled || !Object.values(this.selected).some(Boolean)) return;
    this.running = true;
    const categories = { ...this.selected };
    if (!this.current()) {
      // Return the selection so the controller can report a stale plan.
      this.settle({ categories, titleEdits: [], failed: 0 });
      this.close();
      return;
    }
    try {
      let result: CurrentSelection = { categories, titleEdits: [], failed: 0 };
      if (categories.web) {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl('h2', { text: tr(this.settings, 'currentFetchingTitle') });
        const progress = contentEl.createEl('p', {
          text: tr(this.settings, 'currentFetchingProgress', { done: 0, total: this.options.links.length })
        });
        new Setting(contentEl).addButton(btn => btn.setButtonText(tr(this.settings, 'cancel')).onClick(() => this.close()));
        const fetched = await resolveCurrentTitles(this.options.links, this.titles,
          () => !this.settled && this.current(), (done, total) => {
            progress.setText(tr(this.settings, 'currentFetchingProgress', { done, total }));
          });
        result = { categories, ...fetched };
      }
      if (!this.settled) { this.settle(result); this.close(); }
    } catch {
      if (!this.settled) { this.settle(null); this.close(); }
    }
  }

  onClose(): void {
    this.contentEl.empty();
    this.settle(null);
  }
}
