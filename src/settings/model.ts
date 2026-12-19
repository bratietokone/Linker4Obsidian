import type { LanguagePreference } from '../locales';
import type { ExternalFormat, ExternalOpenMode } from '../external-links/paths';

import { normalizeCleanerSettings, type CleanerSettings } from '../web-links/cleaner/settings';

export type Behavior = 'link' | 'embed';
export type Category = 'markdown' | 'image' | 'pdf' | 'video' | 'audio' | 'other';
type Rules = Record<Category, Behavior>;

export interface LinkerSettings {
  cleaner: CleanerSettings;
  language: LanguagePreference;
  externalEnabled: boolean;
  externalFormat: ExternalFormat;
  externalOpenMode: ExternalOpenMode;
  automaticWiki: boolean;
  automaticWebTitles: boolean;
  currentNoteWebTitles: boolean;
  webTitleContextMenu: boolean;
  processNewNotes: boolean;
  showConversionRibbon: boolean;
  automaticYouTube: boolean;
  pasteYouTube: boolean;
  rules: Rules;
  additionalEmbedExtensions: string;
  additionalLinkExtensions: string;
}

const DEFAULT_SETTINGS: LinkerSettings = {
  cleaner: normalizeCleanerSettings(null),
  language: 'auto',
  externalEnabled: true,
  externalFormat: 'markdown',
  externalOpenMode: 'open',
  automaticWiki: true,
  automaticWebTitles: false,
  currentNoteWebTitles: false,
  webTitleContextMenu: true,
  processNewNotes: false,
  showConversionRibbon: true,
  automaticYouTube: true,
  // Keep existing data.json keys: automaticYouTube = master switch,
  // pasteYouTube = automatic handling (paste and typing).
  pasteYouTube: true,
  rules: { markdown: 'link', image: 'embed', pdf: 'embed', video: 'embed', audio: 'embed', other: 'link' },
  additionalEmbedExtensions: '',
  additionalLinkExtensions: ''
};

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function choice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find(option => option === value) ?? fallback;
}

/** Normalize untrusted persisted JSON, not the live settings object.
 * Missing/invalid known values fall back independently. No coercion, no
 * inherited properties, and a fresh rules object for every plugin instance.
 * Preserve opaque own keys for compatibility with other plugin versions;
 * they are not used by current runtime logic.
 */
export function normalizeSettings(value: unknown): LinkerSettings {
  const saved = asRecord(value);
  const rules = asRecord(own(saved, 'rules'));
  const defaults = DEFAULT_SETTINGS;
  const behavior = (key: Category): Behavior =>
    choice(own(rules, key), ['link', 'embed'], defaults.rules[key]);
  return {
    ...saved,
    cleaner: normalizeCleanerSettings(own(saved, 'cleaner')),
    language: choice(own(saved, 'language'), ['auto', 'en', 'ru', 'es', 'zh-CN'], defaults.language),
    externalEnabled: booleanOr(own(saved, 'externalEnabled'), defaults.externalEnabled),
    externalFormat: choice(own(saved, 'externalFormat'), ['markdown', 'wiki'], defaults.externalFormat),
    externalOpenMode: choice(own(saved, 'externalOpenMode'), ['open', 'reveal'], defaults.externalOpenMode),
    automaticWiki: booleanOr(own(saved, 'automaticWiki'), defaults.automaticWiki),
    automaticWebTitles: booleanOr(own(saved, 'automaticWebTitles'), defaults.automaticWebTitles),
    currentNoteWebTitles: booleanOr(own(saved, 'currentNoteWebTitles'), defaults.currentNoteWebTitles),
    webTitleContextMenu: booleanOr(own(saved, 'webTitleContextMenu'), defaults.webTitleContextMenu),
    processNewNotes: booleanOr(own(saved, 'processNewNotes'), defaults.processNewNotes),
    showConversionRibbon: booleanOr(own(saved, 'showConversionRibbon'), defaults.showConversionRibbon),
    automaticYouTube: booleanOr(own(saved, 'automaticYouTube'), defaults.automaticYouTube),
    pasteYouTube: booleanOr(own(saved, 'pasteYouTube'), defaults.pasteYouTube),
    rules: {
      ...rules,
      markdown: behavior('markdown'),
      image: behavior('image'),
      pdf: behavior('pdf'),
      video: behavior('video'),
      audio: behavior('audio'),
      other: behavior('other')
    },
    additionalEmbedExtensions: stringOr(own(saved, 'additionalEmbedExtensions'), defaults.additionalEmbedExtensions),
    additionalLinkExtensions: stringOr(own(saved, 'additionalLinkExtensions'), defaults.additionalLinkExtensions)
  };
}
