import type { Span, TextEdit } from '../../editor/changes';
import type { CleanerSettings } from './settings';
import { planCleaningBatch } from './batch-plan';

/** Only complete supported link tokens wholly inside this paste. */
export function planPasteCleaning(text: string, ranges: Span[], settings: CleanerSettings): TextEdit[] {
  if (!settings.enabled || !settings.cleanOnPaste || !ranges.length) return [];
  return planCleaningBatch(text, settings, ranges).map(({ edit }) => edit);
}
