export interface Span { from: number; to: number; }
export interface TextEdit extends Span { insert: string; }
export type Touched = Span | Span[];

/** Nonempty changes intersect actual content, not merely adjacent text.
 * A finished standalone URL also accepts a delimiter inserted at its end.
 */
export function intersects(span: Span, changed?: Touched, allowEnd = false): boolean {
  if (!changed) return true;
  const ranges = Array.isArray(changed) ? changed : [changed];
  return ranges.some(range => range.from < range.to &&
    ((span.from < range.to && span.to > range.from) ||
      (allowEnd && range.from === span.to)));
}
