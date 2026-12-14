import { App, Notice, PluginSettingTab, Setting, type Plugin } from 'obsidian';
import type { ExternalFormat, ExternalOpenMode } from '../external-links/paths';
import type { LanguagePreference, TranslationKey } from '../locales';
import { tr } from '../locales/translate';
import { EXTENSIONS } from '../wiki-links/rules';
import type { Behavior, Category, LinkerSettings } from './model';

/** Settings UI only needs these capabilities from the plugin. */
interface SettingsHost {
  settings: LinkerSettings;
  refreshExternalLinkViews(): void;
  saveSettings(): Promise<void>;
}

export class LinkerSettingTab extends PluginSettingTab {
  private activeSection: 'general' | 'external' = 'general';
  constructor(app: App, private plugin: Plugin & SettingsHost) { super(app, plugin); }
  display(): void {
    const { containerEl } = this;
    const t = (key: TranslationKey) => tr(this.plugin.settings, key);
    containerEl.empty();
    // Separate settings pages while preserving support for Obsidian 1.8.7+.
    new Setting(containerEl)
      .addButton(btn => {
        btn.setButtonText(t('tabGeneral'));
        if (this.activeSection === 'general') btn.setCta();
        btn.onClick(() => { this.activeSection = 'general'; this.display(); });
      })
      .addButton(btn => {
        btn.setButtonText(t('tabExternal'));
        if (this.activeSection === 'external') btn.setCta();
        btn.onClick(() => { this.activeSection = 'external'; this.display(); });
      });
    if (this.activeSection === 'external') {
      new Setting(containerEl).setName(t('externalEnabled')).setDesc(t('externalEnabledDesc'))
        .addToggle(toggle => toggle.setValue(this.plugin.settings.externalEnabled).onChange(async value => {
          this.plugin.settings.externalEnabled = value;
          this.plugin.refreshExternalLinkViews();
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl).setName(t('externalFormat')).setDesc(t('externalFormatDesc'))
        .addDropdown(dropdown => dropdown.addOptions({
          markdown: t('externalMarkdown'), wiki: t('externalWiki')
        }).setValue(this.plugin.settings.externalFormat).onChange(async value => {
          this.plugin.settings.externalFormat = value as ExternalFormat;
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl).setName(t('externalOpenMode')).setDesc(t('externalOpenModeDesc'))
        .addDropdown(dropdown => dropdown.addOptions({
          open: t('externalModeOpen'), reveal: t('externalModeReveal')
        }).setValue(this.plugin.settings.externalOpenMode).onChange(async value => {
          this.plugin.settings.externalOpenMode = value as ExternalOpenMode;
          await this.plugin.saveSettings();
        }));
      containerEl.createEl('p', { text: t('externalSettingsHint') });
      return;
    }
    new Setting(containerEl).setName(t('language')).setDesc(t('languageDesc'))
      .addDropdown(d => d.addOptions({
        auto: t('languageAuto'), en: t('languageEnglish'), ru: t('languageRussian'),
        es: t('languageSpanish'), 'zh-CN': t('languageChinese')
      }).setValue(this.plugin.settings.language).onChange(async (value) => {
        if (!['auto', 'en', 'ru', 'es', 'zh-CN'].includes(value)) return;
        this.plugin.settings.language = value as LanguagePreference;
        await this.plugin.saveSettings();
        this.display();
        new Notice(tr(this.plugin.settings, 'languageChanged'));
      }));
    new Setting(containerEl).setName(t('automaticWiki')).setDesc(t('automaticWikiDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.automaticWiki).onChange(async value => {
        this.plugin.settings.automaticWiki = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName(t('processNewNotes')).setDesc(t('processNewNotesDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.processNewNotes).onChange(async value => {
        this.plugin.settings.processNewNotes = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName(t('showConversionRibbon')).setDesc(t('showConversionRibbonDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.showConversionRibbon).onChange(async value => {
        this.plugin.settings.showConversionRibbon = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName(t('webTitlesHeading')).setHeading();
    new Setting(containerEl).setName(t('automaticWebTitles')).setDesc(t('automaticWebTitlesDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.automaticWebTitles).onChange(async value => {
        this.plugin.settings.automaticWebTitles = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName(t('currentNoteWebTitles')).setDesc(t('currentNoteWebTitlesDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.currentNoteWebTitles).onChange(async value => {
        this.plugin.settings.currentNoteWebTitles = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName(t('webTitleContextMenu')).setDesc(t('webTitleContextMenuDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.webTitleContextMenu).onChange(async value => {
        this.plugin.settings.webTitleContextMenu = value;
        await this.plugin.saveSettings();
      }));
    // Group the two related options using native Obsidian settings,
    // without decorative text prefixes or custom styling.
    new Setting(containerEl).setName('YouTube').setHeading();
    // Keep the automatic switch dependent without resetting its saved value.
    let setAutomaticYouTubeDisabled: (disabled: boolean) => void = () => {};
    new Setting(containerEl).setName(t('automaticYouTube')).setDesc(t('automaticYouTubeDesc'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.automaticYouTube).onChange(async value => {
        this.plugin.settings.automaticYouTube = value;
        setAutomaticYouTubeDisabled(!value);
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName(t('pasteYouTube')).setDesc(t('pasteYouTubeDesc'))
      .addToggle(toggle => {
        setAutomaticYouTubeDisabled = disabled => { toggle.setDisabled(disabled); };
        toggle.setValue(this.plugin.settings.pasteYouTube)
          .setDisabled(!this.plugin.settings.automaticYouTube)
          .onChange(async value => {
            this.plugin.settings.pasteYouTube = value;
            await this.plugin.saveSettings();
          });
      });
    new Setting(containerEl).setName(t('fileRules')).setHeading();
    const labels: { cat: Category; name: TranslationKey; desc: string }[] = [
      { cat: 'markdown', name: 'markdown', desc: '.md, .markdown' },
      { cat: 'image', name: 'image', desc: EXTENSIONS.image.join(', ') },
      { cat: 'pdf', name: 'pdf', desc: '.pdf' },
      { cat: 'video', name: 'video', desc: EXTENSIONS.video.join(', ') },
      { cat: 'audio', name: 'audio', desc: EXTENSIONS.audio.join(', ') },
      { cat: 'other', name: 'other', desc: t('otherDesc') }
    ];
    for (const { cat, name, desc } of labels) {
      new Setting(containerEl).setName(t(name)).setDesc(desc)
        .addDropdown(d => d.addOptions({ link: t('link'), embed: t('embed') })
          .setValue(this.plugin.settings.rules[cat]).onChange(async value => {
            this.plugin.settings.rules[cat] = value as Behavior;
            await this.plugin.saveSettings();
          }));
    }
    new Setting(containerEl).setName(t('extraExtensions')).setHeading();
    new Setting(containerEl).setName(t('alwaysEmbed')).setDesc(t('alwaysEmbedDesc'))
      .addText(field => field.setPlaceholder('Epub, tif').setValue(this.plugin.settings.additionalEmbedExtensions)
        .onChange(async value => { this.plugin.settings.additionalEmbedExtensions = value; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t('alwaysLink')).setDesc(t('alwaysLinkDesc'))
      .addText(field => field.setPlaceholder('Zip, exe').setValue(this.plugin.settings.additionalLinkExtensions)
        .onChange(async value => { this.plugin.settings.additionalLinkExtensions = value; await this.plugin.saveSettings(); }));
    containerEl.createEl('p', { text: t('existingLinksHint') });
  }
}
