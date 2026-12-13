import { scanMarkdownLine, type MarkdownComment } from './protectedLine';

/** A conservative line-oriented protection pass, not a CommonMark parser.
 * Both text conversion and external widgets consume the same offsets/masks.
 */
interface ProtectedLine {
  source: string;
  line: string;
  from: number;
  masked: string;
  block: boolean;
  hasComment: boolean;
}
interface Fence {
  char: string;
  width: number;
  quotes: number;
  listIndent: number;
}

function indentation(text: string): number {
  let columns = 0;
  for (const char of text) {
    if (char === '\t') columns += 4 - columns % 4;
    else columns++;
  }
  return columns;
}

function containerPrefix(line: string) {
  let body = line;
  let quotes = 0;
  let listIndent = 0;
  let hasList = false;
  // Recognize explicit quote/list markers without treating ordinary list
  // text as code. The resulting body is only used for block detection.
  for (;;) {
    // At least four columns may be literal indented code, not a
    // new list or quotation. Leave those markers in the protected body.
    if (indentation(/^[ \t]*/.exec(body)?.[0] ?? '') >= 4) break;
    const quote = /^[ \t]*>[ \t]?/.exec(body);
    if (quote) {
      quotes++;
      listIndent = 0;
      body = body.slice(quote[0].length);
      continue;
    }
    const list = /^[ \t]*(?:[-+*]|\d{1,9}[.)])([ \t]+)/.exec(body);
    if (!list) break;
    hasList = true;
    // Excess padding after a list marker can introduce indented code.
    const consumed = list[1].length > 4 || list[1].includes('\t')
      ? list[0].length - list[1].length + 1
      : list[0].length;
    listIndent += indentation(body.slice(0, consumed));
    body = body.slice(consumed);
  }
  const indent = indentation(/^[ \t]*/.exec(body)?.[0] ?? '');
  return { body, quotes, hasList, listIndent, indent };
}

export function* scanMarkdownDocument(text: string): Generator<ProtectedLine> {
  let frontmatter: string | null = null;
  let fence: Fence | null = null;
  let comment: MarkdownComment | null = null;
  let ticks = 0;
  let lastQuotes = 0;
  let listContext: { quotes: number; indent: number } | null = null;
  let offset = 0;
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  for (const source of lines) {
    const line = source.replace(/\r?\n$/, '').replace(/\r$/, '');
    const from = offset;
    offset += source.length;
    const prefix = containerPrefix(line);
    const blank = prefix.body.trim() === '';
    let block = false;
    const first = from === 0 ? line.replace(/^\uFEFF/, '') : line;
    if (from === 0 && /^(?:---|\+\+\+)[ \t]*$/.test(first)) {
      frontmatter = first.trim();
      block = true;
    } else if (frontmatter) {
      block = true;
      const closing = line.replace(/[ \t]+$/, '');
      if (closing === frontmatter || (frontmatter === '---' && closing === '...')) frontmatter = null;
    } else if (!comment) {
      // Quoted and explicitly list-prefixed fences end at their container
      // boundary. A blank line alone does not close an ordinary/list fence.
      if (fence && ((!blank && prefix.quotes < fence.quotes) ||
        (fence.quotes === prefix.quotes && fence.listIndent > 0 && !blank &&
          (prefix.hasList ? prefix.listIndent <= fence.listIndent : prefix.indent < fence.listIndent)))) {
        fence = null;
      }
      // Remember the indentation of an explicit list item so a fence on a
      // following continuation line is recognized relative to its container.
      if (prefix.hasList) {
        listContext = prefix.listIndent > 0 ? { quotes: prefix.quotes, indent: prefix.listIndent } : null;
      } else if (listContext && !blank &&
        (listContext.quotes !== prefix.quotes || prefix.indent < listContext.indent)) {
        listContext = null;
      }
      const containerIndent = prefix.hasList ? 0 : (listContext?.indent ?? 0);
      const relativeIndent = prefix.indent - containerIndent;
      const marker = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(prefix.body);
      if (fence) {
        block = true;
        if (marker && !prefix.hasList && prefix.quotes === fence.quotes &&
          prefix.indent >= fence.listIndent && prefix.indent <= fence.listIndent + 3 &&
          marker[1][0] === fence.char && marker[1].length >= fence.width && !marker[2].trim()) {
          fence = null;
        }
      } else if (marker && relativeIndent >= 0 && relativeIndent <= 3 &&
        (marker[1][0] !== '`' || !marker[2].includes('`'))) {
        block = true;
        fence = { char: marker[1][0], width: marker[1].length, quotes: prefix.quotes, listIndent: prefix.hasList ? prefix.listIndent : containerIndent };
      } else if (prefix.indent >= 4) {
        // Conservative: also preserve deeply indented list continuation
        // text instead of risking changes to indented code.
        block = true;
      }
    }
    if (block) {
      ticks = 0;
      yield { source, line, from, masked: ' '.repeat(line.length), block, hasComment: false };
      lastQuotes = prefix.quotes;
      continue;
    }
    // Code spans can continue within a paragraph, but not across a blank
    // line, an explicit new list item or a changed quotation boundary.
    if (!comment && (blank || prefix.hasList || prefix.quotes !== lastQuotes)) ticks = 0;
    const scanned = scanMarkdownLine(line, comment, ticks);
    comment = scanned.comment;
    ticks = scanned.inlineTicks;
    lastQuotes = prefix.quotes;
    yield { source, line, from, masked: scanned.masked, block, hasComment: scanned.hasComment };
  }
}
