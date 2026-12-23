import { App, PluginSettingTab, Setting, requireApiVersion, type Plugin, type SettingDefinitionItem } from 'obsidian';
import type { TranslationKey } from '../locales';
import { tr } from '../locales/translate';
import { cleanerSettings } from './cleaner';
import { generalSettings } from './general';
import { externalSettings } from './external';
import { renderLegacySection, type SettingsHost } from './sections';

type Section = 'general' | 'external' | 'cleaner';

/** Obsidian 1.13+ indexes the declarations; older versions render the
 * same row definitions through the original tab buttons. */
export class LinkerSettingTab extends PluginSettingTab {
  private activeSection: Section = 'general';
  constructor(app: App, plugin: Plugin, private readonly host: SettingsHost) { super(app, plugin); }

  private t = (key: TranslationKey) => tr(this.host.getLinkerSettings(), key);
  private refresh(): void {
    if (requireApiVersion('1.13.0')) this.update();
    else this.renderLegacy();
  }

  private section(section: Section) {
    switch (section) {
      case 'general': return generalSettings(this.host, this.t, () => this.refresh());
      case 'external': return externalSettings(this.host, this.t);
      case 'cleaner': return cleanerSettings(this.app, this.host.getLinkerSettings().cleaner, this.t,
        () => this.host.saveSettings(), () => this.refresh());
    }
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // Real declarative pages are indexed even when not open. In particular
    // no invisible placeholder rows or duplicate, separately-maintained forms.
    return [
      { type: 'page', name: this.t('tabExternal'), items: this.section('external') },
      { type: 'page', name: this.t('cleanerTab'), items: this.section('cleaner') },
      ...this.section('general')
    ];
  }

  // Required fallback for the manifest's existing 1.8.7 minimum.
  display(): void { this.renderLegacy(); }

  private renderLegacy(): void {
    const { containerEl } = this;
    containerEl.empty();
    const nav = new Setting(containerEl);
    for (const [section, key] of [
      ['general', 'tabGeneral'], ['external', 'tabExternal'], ['cleaner', 'cleanerTab']
    ] as const) {
      nav.addButton(btn => {
        btn.setButtonText(this.t(key));
        if (this.activeSection === section) btn.setCta();
        btn.onClick(() => { this.activeSection = section; this.renderLegacy(); });
      });
    }
    renderLegacySection(containerEl, this.section(this.activeSection));
  }
}
