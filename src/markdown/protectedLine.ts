/** Shared single-line masking for HTML and Obsidian comments and inline code.
 * Offsets are preserved (UTF-16 code units); inline tick state can carry
 * within a paragraph. This is not a complete Markdown parser.
 */
export type MarkdownComment = 'html' | 'obsidian';

interface MaskedLine {
  masked: string;
  comment: MarkdownComment | null;
  hasComment: boolean;
  inlineTicks: number;
}

export function scanMarkdownLine(line: string, previousComment: MarkdownComment | null, previousTicks = 0): MaskedLine {
  let comment = previousComment;
  let hasComment = comment !== null;
  let inlineTicks = previousTicks;
  let masked = '';
  for (let i = 0; i < line.length;) {
    if (comment) {
      const delimiter = comment === 'html' ? '-->' : '%%';
      const end = line.indexOf(delimiter, i);
      if (end === -1) {
        masked += ' '.repeat(line.length - i);
        break;
      }
      masked += ' '.repeat(end + delimiter.length - i);
      i = end + delimiter.length;
      comment = null;
      continue;
    }
    if (!inlineTicks && line[i] === '\\' && i + 1 < line.length) {
      masked += line.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (!inlineTicks && (line.startsWith('<!--', i) || line.startsWith('%%', i))) {
      comment = line.startsWith('<!--', i) ? 'html' : 'obsidian';
      const width = comment === 'html' ? 4 : 2;
      hasComment = true;
      masked += ' '.repeat(width);
      i += width;
      continue;
    }
    if (line[i] === '`') {
      let end = i + 1;
      while (line[end] === '`') end++;
      const count = end - i;
      if (!inlineTicks) inlineTicks = count;
      else if (inlineTicks === count) inlineTicks = 0;
      masked += ' '.repeat(count);
      i = end;
      continue;
    }
    masked += inlineTicks ? ' ' : line[i];
    i++;
  }
  return { masked, comment, hasComment, inlineTicks };
}
