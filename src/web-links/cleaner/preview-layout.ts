import { Setting, type Modal } from 'obsidian';

/** Only the list scrolls. The header and actions stay visible. */
export function cleanerLayout(modal: Modal, title: string, back?: { label: string; action: () => void }) {
  modal.modalEl.addClass('linker-cleaner-modal');
  const el = modal.contentEl;
  el.empty();
  el.addClass('linker-cleaner-layout');
  const header = el.createDiv({ cls: 'linker-cleaner-header' });
  const titleRow = header.createDiv({ cls: 'linker-cleaner-title' });
  if (back) {
    new Setting(titleRow).addButton(btn => {
      btn.setIcon('arrow-left').setTooltip(back.label).onClick(back.action);
      btn.buttonEl.setAttribute('aria-label', back.label);
    }).settingEl.addClass('linker-cleaner-back');
  }
  titleRow.createEl('h2', { text: title });
  const list = el.createDiv({ cls: 'linker-cleaner-batch-list' });
  const footer = el.createDiv({ cls: 'linker-cleaner-footer' });
  return { header, list, footer };
}

/** Keep presentation on the wrapper, not on Obsidian's Setting row.
 * Native themes can reset a Setting's own padding and corner radius. */
export function cleanerCard(parent: HTMLElement): Setting {
  return new Setting(parent.createDiv({ cls: 'linker-cleaner-card' }));
}

export function cleanerNotePath(path: string): { name: string; folder: string } {
  const slash = path.lastIndexOf('/');
  return { name: path.slice(slash + 1), folder: slash < 0 ? '/' : path.slice(0, slash + 1) };
}

export function renderCleanerNoteIdentity(parent: HTMLElement, path: string): void {
  const { name, folder } = cleanerNotePath(path);
  const identity = parent.createDiv({ cls: 'linker-cleaner-note-identity' });
  identity.createEl('strong', { text: name });
  identity.createDiv({ text: folder, cls: 'linker-cleaner-note-folder' });
}

/** Selection uses native checkboxes, including the mixed state. Move their
 * actual DOM node in front of the content so keyboard and visual order agree. */
export function addCleanerCheckbox(setting: Setting, label: string, checked: boolean,
  mixed: boolean, update: (value: boolean) => void): HTMLInputElement {
  const input = setting.controlEl.createEl('input', { type: 'checkbox', cls: 'linker-cleaner-checkbox', attr: { 'aria-label': label } });
  input.checked = checked;
  input.indeterminate = mixed;
  input.addEventListener('change', () => update(input.checked));
  setting.settingEl.prepend(input);
  return input;
}
