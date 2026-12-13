import { createHash } from 'node:crypto';

export interface ConversionPlan {
  path: string;
  before: string;
  after: string;
  changes: number;
}
interface Result { text: string; changes: number; }

function digest(text: string): string {
  return createHash('sha256').update(text, 'utf16le').digest('hex');
}

/** Keep fingerprints, not copies of whole notes, for vault-wide previews. */
export function createPlan(path: string, before: string, result: Result): ConversionPlan {
  return { path, before: digest(before), after: digest(result.text), changes: result.changes };
}

/** Recompute only on the confirmed input and accept only the confirmed output. */
export function checkedOutput(plan: ConversionPlan, current: string, transform: (text: string) => Result): string | null {
  if (digest(current) !== plan.before) return null;
  const result = transform(current);
  return result.changes === plan.changes && digest(result.text) === plan.after ? result.text : null;
}

export class StaleConversionError extends Error {}

/** Transformations preserve line count. Keep unrelated lines out of editor
 * transactions and trim common prefixes/suffixes of changed lines.
 * Offsets refer to the original document, in UTF-16 code units.
 */
export function lineEdits(before: string, after: string): { from: number; to: number; text: string }[] {
  const a = before.split('\n'), b = after.split('\n');
  if (a.length !== b.length) throw new Error('Unexpected change in line count');
  const edits: { from: number; to: number; text: string }[] = [];
  let offset = 0;
  for (let i = 0; i < a.length; i++) {
    const old = a[i], next = b[i];
    if (old !== next) {
      let start = 0;
      while (start < old.length && start < next.length && old[start] === next[start]) start++;
      let end = old.length, nextEnd = next.length;
      while (end > start && nextEnd > start && old[end - 1] === next[nextEnd - 1]) {
        end--; nextEnd--;
      }
      edits.push({ from: offset + start, to: offset + end, text: next.slice(start, nextEnd) });
    }
    offset += old.length + 1;
  }
  return edits;
}
