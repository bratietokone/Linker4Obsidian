import { hint, row, type SettingsHost, type SettingsItem, type Translate } from './sections';

export function externalSettings(host: SettingsHost, t: Translate): SettingsItem[] {
  const settings = () => host.getLinkerSettings();
  return [
    row(t('externalEnabled'), t('externalEnabledDesc'), setting => {
      setting.addToggle(toggle => toggle.setValue(settings().externalEnabled).onChange(async value => {
        settings().externalEnabled = value;
        host.refreshExternalLinkViews();
        await host.saveSettings();
      }));
    }),
    row(t('externalFormat'), t('externalFormatDesc'), setting => {
      setting.addDropdown(dropdown => dropdown.addOptions({
        markdown: t('externalMarkdown'), wiki: t('externalWiki')
      }).setValue(settings().externalFormat).onChange(async value => {
        if (value !== 'markdown' && value !== 'wiki') return;
        settings().externalFormat = value;
        await host.saveSettings();
      }));
    }),
    row(t('externalOpenMode'), t('externalOpenModeDesc'), setting => {
      setting.addDropdown(dropdown => dropdown.addOptions({
        open: t('externalModeOpen'), reveal: t('externalModeReveal')
      }).setValue(settings().externalOpenMode).onChange(async value => {
        if (value !== 'open' && value !== 'reveal') return;
        settings().externalOpenMode = value;
        await host.saveSettings();
      }));
    }),
    hint(t('externalSettingsHint'))
  ];
}
