import { scanMarkdownDocument } from '../markdown/protectedDocument';
import type { Span, Touched } from '../editor/changes';

export interface WebLinkCandidate extends Span {
  /** Exact source token, including angle brackets for an autolink. */
  source: string;
  url: string;
}

export interface LabeledWebLink extends WebLinkCandidate {
  labelFrom: number;
  labelTo: number;
}

/** Lexical URL validation only. The transport must separately enforce its
 * network policy for every connection and redirect. Never fetch here. */
export function parseWebUrl(value: string): URL | null {
  if (!/^https?:\/\//i.test(value) || /[\s<>"\\|]/u.test(value)) return null;
  // Reject raw ASCII C0 controls and DEL before URL parsing can remove or
  // encode them. Preserve the existing treatment of C1 and encoded bytes.
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password &&
      (url.protocol === 'http:' || url.protocol === 'https:') ? url : null;
  } catch { return null; }
}

function balancedEnd(line: string, start: number, open: string, close: string): number {
  let depth = 0;
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] === open) depth++;
    else if (line[i] === close && --depth === 0) return i + 1;
  }
  return -1;
}

function labeledDestination(raw: string): string | null {
  // Support inline destinations with optional quoted Markdown titles.
  // Ambiguous or escaped destinations are left unchanged.
  const value = raw.trim();
  const match = value.startsWith('<')
    ? /^<([^<>]+)>(?:[ \t]+(?:"[^"]*"|'[^']*'))?$/.exec(value)
    : /^(\S+?)(?:[ \t]+(?:"[^"]*"|'[^']*'))?$/.exec(value);
  return match && parseWebUrl(match[1]) ? match[1] : null;
}

function trimProsePunctuation(value: string): string {
  let balance = 0;
  for (const char of value) {
    if (char === '(') balance++;
    else if (char === ')') balance--;
  }
  let end = value.length;
  while (end > 0) {
    const char = value[end - 1];
    if (char === ')' && balance < 0) { balance++; end--; }
    else if (/[.,;:!?]/.test(char)) end--;
    else break;
  }
  return value.slice(0, end);
}

/** Require the complete URL to be inside newly pasted text, never just
 * intersecting it. Omit this argument for an explicit current-note scan. */
function covered(candidate: Span, touched?: Touched): boolean {
  if (!touched) return true;
  return (Array.isArray(touched) ? touched : [touched]).some(range =>
    candidate.from >= range.from && candidate.to <= range.to && candidate.from < candidate.to);
}

/** Conservative plain URL / autolink discovery, not a CommonMark parser.
 * Skip bracketed syntax, inline destinations, comments, code and metadata.
 * Ambiguous constructs are left for explicit editing, not guessed. */
function scanWebLinks(text: string, touched?: Touched, labeled = false): (WebLinkCandidate | LabeledWebLink)[] {
  const result: (WebLinkCandidate | LabeledWebLink)[] = [];
  const token = /https?:\/\/[^\s<>"'\\\x60[\]{}|]+/iy;
  let htmlBlock = false;
  for (const { line, from, masked, block, hasComment } of scanMarkdownDocument(text)) {
    if (htmlBlock) {
      if (!line.trim()) htmlBlock = false;
      continue;
    }
    if (block || hasComment) continue;
    // Reference definitions and raw HTML are deliberately not rewritten.
    if (/^\s{0,3}\[[^\]]+\]:/.test(masked)) continue;
    if (/<\/?[a-z][a-z0-9-]*(?:\s|\/?>)/i.test(masked)) {
      if (/^\s*<(?:script|style|pre|textarea|div|table|section|article)(?:\s|>)/i.test(masked)) htmlBlock = true;
      continue;
    }
    for (let i = 0; i < masked.length;) {
      const char = masked[i];
      if (char === '\\') { i += 2; continue; }
      if (char === '[') {
        const start = i;
        const labelEnd = balancedEnd(masked, i, '[', ']');
        if (labelEnd < 0) break;
        i = labelEnd;
        let next = i;
        while (next < masked.length && /[ \t]/.test(masked[next])) next++;
        if (masked[next] === '(') {
          const end = balancedEnd(masked, next, '(', ')');
          if (end < 0) break;
          i = end;
          if (labeled && next === labelEnd && labelEnd > start + 2 &&
              masked[start - 1] !== '!' && masked[start + 1] !== '[' &&
              masked.slice(start, end) === line.slice(start, end)) {
            const url = labeledDestination(line.slice(next + 1, end - 1));
            const candidate = url && { from: from + start, to: from + end,
              source: line.slice(start, end), url, labelFrom: from + start + 1,
              labelTo: from + labelEnd - 1 };
            if (candidate && covered(candidate, touched)) result.push(candidate);
          }
        } else if (masked[next] === '[') {
          const end = balancedEnd(masked, next, '[', ']');
          if (end < 0) break;
          i = end;
        }
        continue;
      }
      const angle = char === '<';
      const start = i;
      const urlStart = angle ? i + 1 : i;
      // Do not match the tail of a larger identifier or URI.
      if (start > 0 && !/[\s(>{=:,;]/u.test(masked[start - 1])) { i++; continue; }
      if (angle) {
        const close = masked.indexOf('>', urlStart);
        if (close === -1) break;
        i = close + 1;
        const url = line.slice(urlStart, close);
        if (masked.slice(urlStart, close) !== url || !parseWebUrl(url)) continue;
        const candidate = { from: from + start, to: from + i, source: line.slice(start, i), url };
        if (covered(candidate, touched)) result.push(candidate);
        continue;
      }
      token.lastIndex = urlStart;
      const match = token.exec(masked);
      if (!match) { i++; continue; }
      i = token.lastIndex;
      // A token cut short by an unsupported URI character is ambiguous.
      if (i < masked.length && /[[\]{}|\\]/.test(masked[i])) continue;
      const url = trimProsePunctuation(match[0]);
      if (!parseWebUrl(url) || line.slice(start, start + url.length) !== url) continue;
      const candidate = { from: from + start, to: from + start + url.length, source: url, url };
      if (covered(candidate, touched)) result.push(candidate);
    }
  }
  return result;
}

export function collectWebLinks(text: string, touched?: Touched): WebLinkCandidate[] {
  return scanWebLinks(text, touched);
}

/** Explicit refresh only: automatic paste and note conversion never
 * overwrite labels that already exist. */
export function collectLabeledWebLinks(text: string): LabeledWebLink[] {
  return scanWebLinks(text, undefined, true).filter((link): link is LabeledWebLink => 'labelFrom' in link);
}

/** Explicit URL actions may target either a standalone URL or a labeled
 * destination. Use the same protected document scan for both. */
export function collectAllWebLinks(text: string, touched?: Touched): (WebLinkCandidate | LabeledWebLink)[] {
  return scanWebLinks(text, touched, true);
}
