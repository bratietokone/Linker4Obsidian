import type { TextEdit, Touched } from '../../editor/changes';
import { collectCleanerTargets, planManualCleaning, type CleanerTarget } from './manual-plan';
import type { CleanerSettings } from './settings';

export interface CleaningChange {
  readonly target: CleanerTarget;
  readonly edit: TextEdit;
  readonly removed: readonly string[];
}

/** Validate a selected subset in original-note coordinates. One document
 * scan after constructing the prospective text, not one scan per URL. */
export function validCleaningBatch(text: string, changes: readonly CleaningChange[]): boolean {
  const chunks: string[] = [];
  let previous = 0, shift = 0;
  const expected = new Map<number, { to: number; destination: number; url: string; source: string }>();
  for (const { target, edit } of changes) {
    if (edit.from < previous || edit.from !== target.destination.from || edit.to !== target.destination.to ||
        target.from > edit.from || target.to < edit.to ||
        text.slice(target.from, target.to) !== target.source ||
        text.slice(edit.from, edit.to) !== target.url) return false;
    chunks.push(text.slice(previous, edit.from), edit.insert);
    previous = edit.to;
    const delta = edit.insert.length - (edit.to - edit.from);
    expected.set(target.from + shift, {
      to: target.to + shift + delta, destination: edit.from + shift, url: edit.insert,
      source: text.slice(target.from, edit.from) + edit.insert + text.slice(edit.to, target.to)
    });
    shift += delta;
  }
  if (!changes.length) return true;
  chunks.push(text.slice(previous));
  for (const target of collectCleanerTargets(chunks.join(''))) {
    const want = expected.get(target.from);
    if (!want) continue;
    if (target.to !== want.to || target.destination.from !== want.destination ||
        target.url !== want.url || target.source !== want.source) return false;
    expected.delete(target.from);
  }
  return !expected.size;
}

/** Pure offline discovery. Omit touched ranges for an explicit note scan.
 * Apply the single-token guards locally, then verify the complete batch in
 * document context. An ambiguous batch is never offered for confirmation. */
export function planCleaningBatch(text: string, settings: CleanerSettings, touched?: Touched): CleaningChange[] {
  if (!settings.enabled) return [];
  const changes = collectCleanerTargets(text, touched).flatMap(target => {
    const local = { ...target, from: 0, to: target.source.length,
      destination: { from: target.destination.from - target.from, to: target.destination.to - target.from } };
    const plan = planManualCleaning(target.source, local, settings);
    if (plan.status !== 'cleaned') return [];
    return [{ target, edit: { from: target.from + plan.edit.from,
      to: target.from + plan.edit.to, insert: plan.edit.insert }, removed: plan.removed }];
  });
  return validCleaningBatch(text, changes) ? changes : [];
}

/** Recompute the rules at confirmation, without trusting UI-supplied edits. */
export function selectCleaningBatch(text: string, settings: CleanerSettings,
  preview: readonly CleaningChange[], selected: ReadonlySet<number>): CleaningChange[] | null {
  const fresh = planCleaningBatch(text, settings);
  if (fresh.length !== preview.length || fresh.some((change, i) =>
    change.edit.from !== preview[i].edit.from || change.edit.to !== preview[i].edit.to ||
    change.edit.insert !== preview[i].edit.insert || change.target.source !== preview[i].target.source ||
    JSON.stringify(change.removed) !== JSON.stringify(preview[i].removed))) return null;
  if ([...selected].some(index => !Number.isInteger(index) || index < 0 || index >= fresh.length)) return null;
  const changes = fresh.filter((_, index) => selected.has(index));
  return validCleaningBatch(text, changes) ? changes : null;
}
