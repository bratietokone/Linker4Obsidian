import { App, Notice, PluginSettingTab, Setting, type Plugin } from 'obsidian';
import type { ExternalFormat, ExternalOpenMode } from '../external-links/paths';
import type { LanguagePreference, TranslationKey } from '../locales';
import { tr } from '../locales/translate';
import { renderCleanerSettings } from './cleaner';
import { EXTENSIONS } from '../wiki-links/rules';
import type { Behavior, Category, LinkerSettings } from './model';

/** Settings UI only needs these capabilities from the plugin. */
interface SettingsHost {
  getLinkerSettings(): LinkerSettings;
  refreshExternalLinkViews(): void;
  saveSettings(): Promise<void>;
}

export class LinkerSettingTab extends PluginSettingTab {
  private activeSection: 'general' | 'external' | 'cleaner' = 'general';
  constructor(app: App, plugin: Plugin, private readonly host: SettingsHost) { super(app, plugin); }
  display(): void {
    const { containerEl } = this;
    const t = (key: TranslationKey) => tr(this.host.getLinkerSettings(), key);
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
      })
      .addButton(btn => {
        btn.setButtonText(t('cleanerTab'));
        if (this.activeSection === 'cleaner') btn.setCta();
        btn.onClick(() => { this.activeSection = 'cleaner'; this.display(); });
      });
    if (this.activeSection === 'cleaner') {
      renderCleanerSettings(this.app, containerEl, this.host.getLinkerSettings().cleaner, t,
        () => this.host.saveSettings(), () => this.display());
      return;
    }
    if (this.activeSection === 'external') {
      new Setting(containerEl).setName(t('externalEnabled')).setDesc(t('externalEnabledDesc'))
        .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().externalEnabled).onChange(async value => {
          this.host.getLinkerSettings().externalEnabled = value;
          this.host.refreshExternalLinkViews();
          await this.host.saveSettings();
        }));
      new Setting(containerEl).setName(t('externalFormat')).setDesc(t('externalFormatDesc'))
        .addDropdown(dropdown => dropdown.addOptions({
          markdown: t('externalMarkdown'), wiki: t('externalWiki')
        }).setValue(this.host.getLinkerSettings().externalFormat).onChange(async value => {
          this.host.getLinkerSettings().externalFormat = value as ExternalFormat;
          await this.host.saveSettings();
        }));
      new Setting(containerEl).setName(t('externalOpenMode')).setDesc(t('externalOpenModeDesc'))
        .addDropdown(dropdown => dropdown.addOptions({
          open: t('externalModeOpen'), reveal: t('externalModeReveal')
        }).setValue(this.host.getLinkerSettings().externalOpenMode).onChange(async value => {
          this.host.getLinkerSettings().externalOpenMode = value as ExternalOpenMode;
          await this.host.saveSettings();
        }));
      containerEl.createEl('p', { text: t('externalSettingsHint') });
      return;
    }
    new Setting(containerEl).setName(t('language')).setDesc(t('languageDesc'))
      .addDropdown(d => d.addOptions({
        auto: t('languageAuto'), en: t('languageEnglish'), ru: t('languageRussian'),
        es: t('languageSpanish'), 'zh-CN': t('languageChinese')
      }).setValue(this.host.getLinkerSettings().language).onChange(async (value) => {
        if (!['auto', 'en', 'ru', 'es', 'zh-CN'].includes(value)) return;
        this.host.getLinkerSettings().language = value as LanguagePreference;
        await this.host.saveSettings();
        this.display();
        new Notice(tr(this.host.getLinkerSettings(), 'languageChanged'));
      }));
    new Setting(containerEl).setName(t('automaticWiki')).setDesc(t('automaticWikiDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().automaticWiki).onChange(async value => {
        this.host.getLinkerSettings().automaticWiki = value;
        await this.host.saveSettings();
      }));
    new Setting(containerEl).setName(t('processNewNotes')).setDesc(t('processNewNotesDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().processNewNotes).onChange(async value => {
        this.host.getLinkerSettings().processNewNotes = value;
        await this.host.saveSettings();
      }));
    new Setting(containerEl).setName(t('showConversionRibbon')).setDesc(t('showConversionRibbonDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().showConversionRibbon).onChange(async value => {
        this.host.getLinkerSettings().showConversionRibbon = value;
        await this.host.saveSettings();
      }));
    new Setting(containerEl).setName(t('webTitlesHeading')).setHeading();
    new Setting(containerEl).setName(t('automaticWebTitles')).setDesc(t('automaticWebTitlesDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().automaticWebTitles).onChange(async value => {
        this.host.getLinkerSettings().automaticWebTitles = value;
        await this.host.saveSettings();
      }));
    new Setting(containerEl).setName(t('currentNoteWebTitles')).setDesc(t('currentNoteWebTitlesDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().currentNoteWebTitles).onChange(async value => {
        this.host.getLinkerSettings().currentNoteWebTitles = value;
        await this.host.saveSettings();
      }));
    new Setting(containerEl).setName(t('webTitleContextMenu')).setDesc(t('webTitleContextMenuDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().webTitleContextMenu).onChange(async value => {
        this.host.getLinkerSettings().webTitleContextMenu = value;
        await this.host.saveSettings();
      }));
    // Group the two related options using native Obsidian settings,
    // without decorative text prefixes or custom styling.
    new Setting(containerEl).setName('YouTube').setHeading();
    // Keep the automatic switch dependent without resetting its saved value.
    let setAutomaticYouTubeDisabled: (disabled: boolean) => void = () => {};
    new Setting(containerEl).setName(t('automaticYouTube')).setDesc(t('automaticYouTubeDesc'))
      .addToggle(toggle => toggle.setValue(this.host.getLinkerSettings().automaticYouTube).onChange(async value => {
        this.host.getLinkerSettings().automaticYouTube = value;
        setAutomaticYouTubeDisabled(!value);
        await this.host.saveSettings();
      }));
    new Setting(containerEl)
      .setName(t('pasteYouTube')).setDesc(t('pasteYouTubeDesc'))
      .addToggle(toggle => {
        setAutomaticYouTubeDisabled = disabled => { toggle.setDisabled(disabled); };
        toggle.setValue(this.host.getLinkerSettings().pasteYouTube)
          .setDisabled(!this.host.getLinkerSettings().automaticYouTube)
          .onChange(async value => {
            this.host.getLinkerSettings().pasteYouTube = value;
            await this.host.saveSettings();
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
          .setValue(this.host.getLinkerSettings().rules[cat]).onChange(async value => {
            this.host.getLinkerSettings().rules[cat] = value as Behavior;
            await this.host.saveSettings();
          }));
    }
    new Setting(containerEl).setName(t('extraExtensions')).setHeading();
    new Setting(containerEl).setName(t('alwaysEmbed')).setDesc(t('alwaysEmbedDesc'))
      .addText(field => field.setPlaceholder('Epub, tif').setValue(this.host.getLinkerSettings().additionalEmbedExtensions)
        .onChange(async value => { this.host.getLinkerSettings().additionalEmbedExtensions = value; await this.host.saveSettings(); }));
    new Setting(containerEl).setName(t('alwaysLink')).setDesc(t('alwaysLinkDesc'))
      .addText(field => field.setPlaceholder('Zip, exe').setValue(this.host.getLinkerSettings().additionalLinkExtensions)
        .onChange(async value => { this.host.getLinkerSettings().additionalLinkExtensions = value; await this.host.saveSettings(); }));
    containerEl.createEl('p', { text: t('existingLinksHint') });
  }
}
