import type { Setting } from 'obsidian';
import type { TranslationKey } from '../locales';
import type { CleanerFieldIssue } from '../web-links/cleaner/validation';

type Translate = (key: TranslationKey) => string;
let nextErrorId = 0;

/** Keep the field and its error together, including when a setting also has an Apply button. */
export function addCleanerField(setting: Setting, initial: string, t: Translate, onChange: (value: string) => void) {
  let input!: HTMLInputElement;
  setting.addText(field => {
    input = field.inputEl;
    field.setValue(initial).onChange(onChange);
  });
  const wrapper = setting.controlEl.createDiv({ cls: 'linker-cleaner-field' });
  wrapper.appendChild(input);
  const error = wrapper.createDiv({ cls: 'linker-cleaner-field-error' });
  error.id = 'linker-cleaner-error-' + ++nextErrorId;
  error.setAttribute('aria-live', 'polite');
  const describedBy = input.getAttribute('aria-describedby');
  input.setAttribute('aria-describedby', [describedBy, error.id].filter(Boolean).join(' '));
  input.setAttribute('aria-label', setting.nameEl.textContent ?? '');

  return (issues: readonly CleanerFieldIssue[]): void => {
    // Avoid announcing the same error again when another field changes.
    const message = issues.map(issue => '“' + issue.value + '” — ' + t(issue.code)).join('\n');
    if (error.textContent !== message) error.setText(message);
    if (issues.length) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
}
