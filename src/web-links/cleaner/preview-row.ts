import { Setting } from 'obsidian';
import type { LinkerSettings } from '../../settings/model';
import { tr } from '../../locales/translate';
import type { CleaningChange } from './batch-plan';

export function renderCleaningRow(el: HTMLElement, settings: LinkerSettings, change: CleaningChange,
  line: number, checked: boolean, update: (value: boolean) => void): void {
  const { target, edit, removed } = change;
  const setting = new Setting(el).setName(tr(settings, 'cleanerLine', { line }));
  setting.descEl.createDiv({ text: tr(settings, 'cleanerBefore', { url: target.url }), cls: 'linker-cleaner-preview-url' });
  setting.descEl.createDiv({ text: tr(settings, 'cleanerAfter', { url: edit.insert }), cls: 'linker-cleaner-preview-url' });
  setting.descEl.createDiv({ text: tr(settings, 'cleanerPreviewRemoved') + ': ' + removed.join(', ') });
  setting.addToggle(toggle => toggle.setValue(checked).onChange(update));
}
