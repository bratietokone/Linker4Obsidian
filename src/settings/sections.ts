import { Setting } from 'obsidian';
import type { LinkerSettings } from './model';
import type { TranslationKey } from '../locales';

/** UI declarations shared by legacy display and native settings search.
 * Custom render callbacks retain validation and plugin lifecycle effects. */
export interface SettingsHost {
  getLinkerSettings(): LinkerSettings;
  refreshExternalLinkViews(): void;
  saveSettings(): Promise<void>;
}
export type Translate = (key: TranslationKey) => string;

interface SettingsRowBase {
  name: string;
  desc?: string;
  searchable?: boolean;
}
export type SettingsRow = SettingsRowBase & (
  { render: (setting: Setting) => void | (() => void) } | { render?: never }
);
export interface SettingsGroup {
  type: 'group';
  heading: string;
  items: SettingsRow[];
}
export type SettingsItem = SettingsRow | SettingsGroup;

export function row(name: string, desc: string | undefined, render: (setting: Setting) => void | (() => void)): SettingsRow {
  return { name, desc, render };
}
export function hint(desc: string): SettingsRow {
  return { name: '', desc, searchable: false };
}
export function group(heading: string, items: SettingsRow[]): SettingsGroup {
  return { type: 'group', heading, items };
}

/** No new runtime API is needed by the pre-1.13 renderer. */
export function renderLegacySection(container: HTMLElement, items: SettingsItem[]): void {
  for (const item of items) {
    if ('type' in item) {
      new Setting(container).setName(item.heading).setHeading();
      renderLegacySection(container, item.items);
      continue;
    }
    if (!item.name && !item.render && item.desc) {
      container.createEl('p', { text: item.desc });
      continue;
    }
    const setting = new Setting(container).setName(item.name);
    if (item.desc) setting.setDesc(item.desc);
    item.render?.(setting);
  }
}
