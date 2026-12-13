import { getLanguage } from 'obsidian';
import type { LinkerSettings } from '../settings/model';
import { TRANSLATIONS, localeFromLanguage, type TranslationKey, type UiLocale } from './index';

/** Only interface text is localized; generated note content is never translated. */
export function resolvedLocale(settings: LinkerSettings): UiLocale {
  return localeFromLanguage(settings.language === 'auto' ? getLanguage() : settings.language);
}
export function tr(settings: LinkerSettings, key: TranslationKey, params: Record<string, string | number> = {}): string {
  return TRANSLATIONS[resolvedLocale(settings)][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
}
