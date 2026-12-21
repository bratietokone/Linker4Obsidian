import { Editor, Plugin } from 'obsidian';
import { createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki,
  getExternalEditorExtension, handleExternalAnchorClick, ExternalInsertModal, openExternalTarget, collectRenderableExternalLinks } from './externalLinks';
import { pickLocalPath } from './externalPlatform';
import { registerReadingViewClicks } from './external-links/reading-view';
import { normalizeSettings, type LinkerSettings } from './settings/model';
import { LinkerSettingTab } from './settings/tab';
import { transformText, inInlineCode } from './conversion/transform';
import { youtubeEmbed } from './youtube/embed';
import { ConversionController } from './conversion/controller';
import { AutomaticConversionController } from './editor/automatic';
import { NewNoteController } from './conversion/new-notes';
import { createWebTitleService } from './web-links/transport';
import type { WebTitleService } from './web-links/service';
import { WebTitlePasteController } from './web-links/paste';
import { ManualWebTitleController } from './web-links/manual';
import { ManualCleanerController } from './web-links/cleaner/manual';
import { CurrentCleanerController } from './web-links/cleaner/current';
import { VaultCleanerController } from './web-links/cleaner/vault';
import { localeFromLanguage, type TranslationKey } from './locales';
import { resolvedLocale, tr } from './locales/translate';

export default class LinkerPlugin extends Plugin {
  settings: LinkerSettings = normalizeSettings(null);
  private refreshExternalLinks: () => void = () => {};
  private refreshNewNoteSettings: () => void = () => {};
  private conversionRibbon?: HTMLElement;
  private refreshConversionRibbon: () => void = () => {};
  private refreshWebTitleSettings: () => void = () => {};
  private webTitleService?: WebTitleService;

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    this.settings = normalizeSettings(saved);
    const titles = this.webTitleService = createWebTitleService();
    const conversion = new ConversionController(this.app, () => this.settings, titles);
    this.addSettingTab(new LinkerSettingTab(this.app, this, {
      getLinkerSettings: () => this.settings,
      refreshExternalLinkViews: () => this.refreshExternalLinkViews(),
      saveSettings: () => this.saveSettings(),
    }));
    const externalTranslate = (key: string, params: Record<string, string | number> = {}) =>
      tr(this.settings, key as TranslationKey, params);
    const externalLinks = getExternalEditorExtension(() => this.settings, externalTranslate);
    this.registerEditorExtension(externalLinks.extension);
    this.refreshExternalLinks = externalLinks.refresh;
    registerReadingViewClicks(this, event =>
      handleExternalAnchorClick(event, this.settings, externalTranslate));

    this.addCommand({
      id: 'insert-external-file-link',
      name: tr(this.settings, 'externalInsertFile'),
      editorCallback: (editor: Editor) => {
        if (!this.settings.externalEnabled) return;
        new ExternalInsertModal(this.app, editor, 'file',
          () => this.settings.externalFormat, externalTranslate).open();
      }
    });
    this.addCommand({
      id: 'insert-external-folder-link',
      name: tr(this.settings, 'externalInsertFolder'),
      editorCallback: (editor: Editor) => {
        if (!this.settings.externalEnabled) return;
        new ExternalInsertModal(this.app, editor, 'directory',
          () => this.settings.externalFormat, externalTranslate).open();
      }
    });

    const webPaste = new WebTitlePasteController(this.app, () => this.settings, titles, () => conversion.isBusy);
    const webManual = new ManualWebTitleController(this.app, () => this.settings, titles, () => conversion.isBusy);
    webManual.register(this);
    const cleanerManual = new ManualCleanerController(this.app, () => this.settings, () => conversion.isBusy);
    cleanerManual.register(this);
    const cleanerCurrent = new CurrentCleanerController(this.app, () => this.settings, conversion);
    cleanerCurrent.register(this);
    const cleanerVault = new VaultCleanerController(this.app, () => this.settings, conversion);
    cleanerVault.register(this);
    this.refreshWebTitleSettings = () => webPaste.settingsChanged();
    this.register(() => { cleanerVault.dispose(); cleanerCurrent.dispose(); conversion.dispose(); webPaste.dispose(); webManual.dispose(); cleanerManual.dispose(); titles.dispose(); });
    const automatic = new AutomaticConversionController(this.app, () => this.settings,
      () => conversion.isApplying || webManual.isApplying || cleanerManual.isApplying, webPaste, webManual);
    automatic.register(this);

    conversion.registerCommands(this);
    const newNotes = new NewNoteController(this.app, () => this.settings, () => conversion.isBusy);
    newNotes.register(this);
    this.refreshNewNoteSettings = () => newNotes.settingsChanged();
    this.refreshConversionRibbon = () => this.updateConversionRibbon(conversion);
    this.refreshConversionRibbon();
    // Obsidian restores its ribbon layout during startup. Reconcile any
    // setting changed before layout ready, and never register a disabled
    // ribbon item in the first place.
    let unloaded = false;
    this.register(() => { unloaded = true; });
    this.app.workspace.onLayoutReady(() => {
      if (!unloaded) this.refreshConversionRibbon();
    });
  }
  private updateConversionRibbon(conversion: ConversionController): void {
    if (!this.conversionRibbon && this.settings.showConversionRibbon) {
      this.conversionRibbon = this.addRibbonIcon('link', tr(this.settings, 'currentCommand'), () => {
        if (this.settings.showConversionRibbon) conversion.convertActiveNote();
      });
      this.conversionRibbon.classList.add('linker-conversion-ribbon');
    }
    const ribbon = this.conversionRibbon;
    if (!ribbon) return;
    // Scope the CSS override to our own ribbon. Re-enabling removes the
    // class, allowing Obsidian to manage its normal ribbon layout.
    ribbon.classList.toggle('linker-conversion-ribbon-hidden', !this.settings.showConversionRibbon);
  }
  refreshExternalLinkViews(): void { this.refreshExternalLinks(); }
  async saveSettings(): Promise<void> {
    this.refreshNewNoteSettings();
    this.refreshWebTitleSettings();
    this.refreshConversionRibbon();
    await this.saveData(this.settings);
  }
}

/** Pure helpers exposed for automated regression tests. */
export const __test = { normalizeSettings, transformText, youtubeEmbed, inInlineCode, resolvedLocale, localeFromLanguage, tr, createExternalLink, resolveExternalTarget, isExecutablePath, readExternalLinkFromWiki, openExternalTarget, collectRenderableExternalLinks, getExternalEditorExtension, handleExternalAnchorClick, registerReadingViewClicks, pickLocalPath };