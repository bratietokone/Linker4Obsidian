import { type Modal, type Setting } from 'obsidian';

/** Only the list scrolls. The header and actions stay visible. */
export function cleanerLayout(modal: Modal, title: string) {
  modal.modalEl.addClass('linker-cleaner-modal');
  const el = modal.contentEl;
  el.empty();
  el.addClass('linker-cleaner-layout');
  const header = el.createDiv({ cls: 'linker-cleaner-header' });
  header.createEl('h2', { text: title });
  const list = el.createDiv({ cls: 'linker-cleaner-batch-list' });
  const footer = el.createDiv({ cls: 'linker-cleaner-footer' });
  return { header, list, footer };
}

/** A selection is not a setting toggle. Native checkboxes also support
 * the mixed state when only some links in a note have been selected. */
export function addCleanerCheckbox(setting: Setting, label: string, checked: boolean,
  mixed: boolean, update: (value: boolean) => void): HTMLInputElement {
  const input = setting.controlEl.createEl('input', { type: 'checkbox', cls: 'linker-cleaner-checkbox', attr: { 'aria-label': label } });
  input.checked = checked;
  input.indeterminate = mixed;
  input.addEventListener('change', () => update(input.checked));
  return input;
}
