import { collectAllWebLinks, type WebLinkCandidate, type LabeledWebLink } from '../candidates';
import type { Span, TextEdit, Touched } from '../../editor/changes';
import { cleanWebUrl, type CleanResult } from './clean';
import type { CleanerSettings } from './settings';

export interface CleanerTarget extends WebLinkCandidate {
  destination: Span;
}

function destination(link: WebLinkCandidate | LabeledWebLink, text: string): Span | null {
  let from = link.from;
  if ('labelTo' in link) {
    // Start after "](", not at an occurrence of the URL in the label/title.
    const raw = text.slice(link.labelTo + 2, link.to - 1);
    from = link.labelTo + 2 + raw.length - raw.trimStart().length;
  }
  if (text[from] === '<') from++;
  const to = from + link.url.length;
  return to <= link.to && text.slice(from, to) === link.url ? { from, to } : null;
}

/** Complete supported tokens with exact destination offsets. */
export function collectCleanerTargets(text: string, touched?: Touched): CleanerTarget[] {
  return collectAllWebLinks(text, touched).flatMap(link => {
    // The plain-token scanner stops at apostrophes/backticks. They can also
    // occur in URL text, so never clean a potentially truncated query.
    if (!('labelFrom' in link) && link.source === link.url &&
        /['`]/.test(text[link.to] ?? '')) return [];
    const span = destination(link, text);
    return span ? [{ ...link, destination: span }] : [];
  });
}

/** One complete token containing the cursor or the entire selection.
 * Labels and optional titles may be selected, but only the URL is edited. */
export function findCleanerTarget(text: string, selection: Span): CleanerTarget | null {
  const { from, to } = selection;
  if (from < 0 || from > to || to > text.length) return null;
  const matches = collectCleanerTargets(text).filter(link => link.from <= from && link.to >= to);
  return matches.length === 1 ? matches[0] : null;
}

type Plan =
  | { status: 'cleaned'; edit: TextEdit; removed: readonly string[] }
  | { status: Exclude<CleanResult['status'], 'cleaned'> | 'disabled' | 'stale' };

/** A single exact destination edit. Rescan the prospective document to
 * avoid turning a valid link into ambiguous Markdown (e.g. unmatched
 * parentheses or newly trailing prose punctuation after removing a field). */
export function planManualCleaning(text: string, target: CleanerTarget, settings: CleanerSettings): Plan {
  if (!settings.enabled) return { status: 'disabled' };
  const current = findCleanerTarget(text, target);
  if (!current || current.source !== target.source ||
      current.destination.from !== target.destination.from || current.destination.to !== target.destination.to ||
      current.url !== target.url) return { status: 'stale' };
  const result = cleanWebUrl(current.url, settings);
  if (result.status !== 'cleaned') return { status: result.status };
  const { from, to } = current.destination;
  const after = text.slice(0, from) + result.url + text.slice(to);
  const end = current.to + result.url.length - current.url.length;
  const updated = findCleanerTarget(after, { from: current.from, to: end });
  if (!updated || updated.from !== current.from || updated.to !== end ||
      updated.destination.from !== from || updated.url !== result.url) return { status: 'protected' };
  return { status: 'cleaned', edit: { from, to, insert: result.url }, removed: result.removed };
}
