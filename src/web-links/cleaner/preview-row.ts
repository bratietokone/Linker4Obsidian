import type { LinkerSettings } from '../../settings/model';
import { tr } from '../../locales/translate';
import type { CleaningChange } from './batch-plan';
import { addCleanerCheckbox, cleanerCard } from './preview-layout';

let nextPreviewCheckboxId = 0;

export interface PreviewSegment { text: string; removed: boolean }

/** Compare raw, ordered query fields rather than decoded/re-encoded URLs.
 * In particular, retain the exact encoding, duplicates and fragment.
 * If the proposal is not a pure deletion, show both URLs without marking. */
export function previewSegments(before: string, after: string): PreviewSegment[] {
  const plain = [{ text: before, removed: false }];
  const parse = (url: string) => {
    const hash = url.indexOf('#'), end = hash < 0 ? url.length : hash;
    const query = url.indexOf('?');
    return query < 0 || query >= end
      ? { base: url.slice(0, end), fragment: url.slice(end), fields: [] }
      : { base: url.slice(0, query), fragment: url.slice(end), fields: url.slice(query + 1, end).split('&') };
  };
  const old = parse(before), next = parse(after);
  if (old.base !== next.base || old.fragment !== next.fragment || !old.fields.length) return plain;
  let index = 0;
  const kept = old.fields.map(field => field === next.fields[index] ? (++index, true) : false);
  if (index !== next.fields.length || kept.every(Boolean)) return plain;
  const first = kept.indexOf(true);
  const segments: PreviewSegment[] = [{ text: old.base, removed: false }];
  const append = (text: string, removed: boolean) => {
    const last = segments[segments.length - 1];
    if (last.removed === removed) last.text += text;
    else segments.push({ text, removed });
  };
  append('?', first < 0);
  old.fields.forEach((field, i) => {
    if (i > 0) append('&', !kept[i] || i === first);
    append(field, !kept[i]);
  });
  append(old.fragment, false);
  return segments.filter(segment => segment.text);
}

export function renderCleaningRow(el: HTMLElement, settings: LinkerSettings, change: CleaningChange,
  line: number, checked: boolean, update: (value: boolean) => void): void {
  const { target, edit, removed } = change;
  const title = tr(settings, 'cleanerLine', { line });
  const setting = cleanerCard(el).setName(title);
  setting.settingEl.addClass('linker-cleaner-link-row');
  const comparison = setting.descEl.createDiv({ cls: 'linker-cleaner-comparison' });
  const before = comparison.createDiv({ cls: 'linker-cleaner-url-block' });
  before.createDiv({ text: tr(settings, 'cleanerBeforeLabel'), cls: 'linker-cleaner-url-label' });
  const original = before.createDiv({ cls: 'linker-cleaner-preview-url linker-cleaner-before' });
  for (const segment of previewSegments(target.url, edit.insert)) {
    original.createEl(segment.removed ? 'del' : 'span', { text: segment.text });
  }
  const after = comparison.createDiv({ cls: 'linker-cleaner-url-block linker-cleaner-after' });
  after.createDiv({ text: tr(settings, 'cleanerAfterLabel'), cls: 'linker-cleaner-url-label' });
  after.createDiv({ text: edit.insert, cls: 'linker-cleaner-preview-url' });
  const parameters = setting.descEl.createDiv({ cls: 'linker-cleaner-removed' });
  parameters.createSpan({ text: tr(settings, 'cleanerPreviewRemoved') + ':' });
  for (const name of new Set(removed)) parameters.createSpan({ text: name, cls: 'linker-cleaner-parameter' });
  const input = addCleanerCheckbox(setting, title, checked, false, update);
  // A native label expands the click target without changing the checkbox
  // appearance, keyboard behavior or selection semantics.
  input.id = 'linker-cleaner-preview-' + ++nextPreviewCheckboxId;
  setting.nameEl.empty();
  setting.nameEl.createEl('label', { text: title, attr: { for: input.id } });
}
