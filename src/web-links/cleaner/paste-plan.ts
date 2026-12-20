import type { Span, TextEdit } from '../../editor/changes';
import { collectCleanerTargets, planManualCleaning } from './manual-plan';
import type { CleanerSettings } from './settings';

/** Clean only complete supported link tokens wholly inside this paste.
 * Verify each replacement locally, then verify all edits in document context.
 * Never reinterpret an ambiguous construct or modify pre-existing text. */
export function planPasteCleaning(text: string, ranges: Span[], settings: CleanerSettings): TextEdit[] {
  if (!settings.enabled || !settings.cleanOnPaste || !ranges.length) return [];
  const targets = collectCleanerTargets(text, ranges);
  const planned = targets.flatMap(target => {
    const local = { ...target, from: 0, to: target.source.length,
      destination: { from: target.destination.from - target.from, to: target.destination.to - target.from } };
    const plan = planManualCleaning(target.source, local, settings);
    if (plan.status !== 'cleaned') return [];
    return [{ target, edit: { from: target.from + plan.edit.from,
      to: target.from + plan.edit.to, insert: plan.edit.insert } }];
  });
  if (!planned.length) return [];
  const chunks: string[] = [];
  let previous = 0, shift = 0;
  const expected = new Map<number, { to: number; destination: number; url: string; source: string }>();
  for (const { target, edit } of planned) {
    chunks.push(text.slice(previous, edit.from), edit.insert);
    previous = edit.to;
    const delta = edit.insert.length - (edit.to - edit.from);
    expected.set(target.from + shift, {
      to: target.to + shift + delta, destination: edit.from + shift, url: edit.insert,
      source: text.slice(target.from, edit.from) + edit.insert + text.slice(edit.to, target.to)
    });
    shift += delta;
  }
  chunks.push(text.slice(previous));
  for (const target of collectCleanerTargets(chunks.join(''))) {
    const want = expected.get(target.from);
    if (!want) continue;
    if (target.to !== want.to || target.destination.from !== want.destination ||
        target.url !== want.url || target.source !== want.source) return [];
    expected.delete(target.from);
  }
  return expected.size ? [] : planned.map(({ edit }) => edit);
}
