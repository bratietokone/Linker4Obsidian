import { createHash } from 'node:crypto';

export interface ConversionPlan {
  path: string;
  before: string;
  after: string;
  changes: number;
}
interface Result { text: string; changes: number; }

export function contentFingerprint(text: string): string {
  return createHash('sha256').update(text, 'utf16le').digest('hex');
}

/** Keep fingerprints, not copies of whole notes, for vault-wide previews. */
export function createPlan(path: string, before: string, result: Result): ConversionPlan {
  return { path, before: contentFingerprint(before), after: contentFingerprint(result.text), changes: result.changes };
}

/** Recompute only on the confirmed input and accept only the confirmed output. */
export function checkedResult<T extends Result>(plan: ConversionPlan, current: string, transform: (text: string) => T): T | null {
  if (contentFingerprint(current) !== plan.before) return null;
  const result = transform(current);
  return result.changes === plan.changes && contentFingerprint(result.text) === plan.after ? result : null;
}

export function checkedOutput(plan: ConversionPlan, current: string, transform: (text: string) => Result): string | null {
  return checkedResult(plan, current, transform)?.text ?? null;
}

export class StaleConversionError extends Error {}
