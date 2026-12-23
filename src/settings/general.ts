import { Notice } from 'obsidian';
import type { LanguagePreference, TranslationKey } from '../locales';
import { EXTENSIONS } from '../wiki-links/rules';
import type { Category } from './model';
import { group, hint, row, type SettingsHost, type SettingsItem, type Translate } from './sections';

export function generalSettings(host: SettingsHost, t: Translate, refresh: () => void): SettingsItem[] {
  const settings = () => host.getLinkerSettings();
  const toggle = (key: 'automaticWiki' | 'processNewNotes' | 'showConversionRibbon' |
    'automaticWebTitles' | 'currentNoteWebTitles' | 'webTitleContextMenu', desc: TranslationKey) =>
    row(t(key), t(desc), setting => {
      setting.addToggle(control => control.setValue(settings()[key]).onChange(async value => {
        settings()[key] = value;
        await host.saveSettings();
      }));
    });
  const labels: { cat: Category; name: TranslationKey; desc: string }[] = [
    { cat: 'markdown', name: 'markdown', desc: '.md, .markdown' },
    { cat: 'image', name: 'image', desc: EXTENSIONS.image.join(', ') },
    { cat: 'pdf', name: 'pdf', desc: '.pdf' },
    { cat: 'video', name: 'video', desc: EXTENSIONS.video.join(', ') },
    { cat: 'audio', name: 'audio', desc: EXTENSIONS.audio.join(', ') },
    { cat: 'other', name: 'other', desc: t('otherDesc') }
  ];
  // Both renderers use the same dependent control behavior (without
  // resetting the previously saved automatic preference).
  let disableAutomaticYouTube: (disabled: boolean) => void = () => {};
  const extensions = (key: 'additionalEmbedExtensions' | 'additionalLinkExtensions',
    name: TranslationKey, desc: TranslationKey, placeholder: string) =>
    row(t(name), t(desc), setting => {
      setting.addText(field => field.setPlaceholder(placeholder).setValue(settings()[key])
        .onChange(async value => { settings()[key] = value; await host.saveSettings(); }));
    });
  return [
    row(t('language'), t('languageDesc'), setting => {
      setting.addDropdown(d => d.addOptions({
        auto: t('languageAuto'), en: t('languageEnglish'), ru: t('languageRussian'),
        es: t('languageSpanish'), 'zh-CN': t('languageChinese')
      }).setValue(settings().language).onChange(async value => {
        if (!['auto', 'en', 'ru', 'es', 'zh-CN'].includes(value)) return;
        settings().language = value as LanguagePreference;
        await host.saveSettings();
        refresh();
        new Notice(t('languageChanged'));
      }));
    }),
    toggle('automaticWiki', 'automaticWikiDesc'),
    toggle('processNewNotes', 'processNewNotesDesc'),
    toggle('showConversionRibbon', 'showConversionRibbonDesc'),
    group(t('webTitlesHeading'), [
      toggle('automaticWebTitles', 'automaticWebTitlesDesc'),
      toggle('currentNoteWebTitles', 'currentNoteWebTitlesDesc'),
      toggle('webTitleContextMenu', 'webTitleContextMenuDesc')
    ]),
    group('YouTube', [
      row(t('automaticYouTube'), t('automaticYouTubeDesc'), setting => {
        setting.addToggle(control => control.setValue(settings().automaticYouTube).onChange(async value => {
          settings().automaticYouTube = value;
          disableAutomaticYouTube(!value);
          await host.saveSettings();
        }));
      }),
      row(t('pasteYouTube'), t('pasteYouTubeDesc'), setting => {
        let mounted: (disabled: boolean) => void;
        setting.addToggle(control => {
          mounted = disabled => { control.setDisabled(disabled); };
          disableAutomaticYouTube = mounted;
          control.setValue(settings().pasteYouTube).setDisabled(!settings().automaticYouTube)
            .onChange(async value => { settings().pasteYouTube = value; await host.saveSettings(); });
        });
        return () => {
          if (disableAutomaticYouTube === mounted) disableAutomaticYouTube = () => {};
        };
      })
    ]),
    group(t('fileRules'), labels.map(({cat,name,desc}) =>
      row(t(name), desc, setting => {
        setting.addDropdown(d => d.addOptions({ link: t('link'), embed: t('embed') })
          .setValue(settings().rules[cat]).onChange(async value => {
            if (value !== 'link' && value !== 'embed') return;
            settings().rules[cat] = value;
            await host.saveSettings();
          }));
      }))),
    group(t('extraExtensions'), [
      extensions('additionalEmbedExtensions', 'alwaysEmbed', 'alwaysEmbedDesc', 'Epub, tif'),
      extensions('additionalLinkExtensions', 'alwaysLink', 'alwaysLinkDesc', 'Zip, exe')
    ]),
    hint(t('existingLinksHint'))
  ];
}
