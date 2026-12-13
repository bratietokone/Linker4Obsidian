import type { LinkerSettings } from '../settings/model';
import { createLinkClassifier, type LinkContext } from '../wiki-links/rules';
import { youtubeEmbed } from '../youtube/embed';
import { scanMarkdownLine } from '../markdown/protectedLine';
import { scanMarkdownDocument } from '../markdown/protectedDocument';
import { intersects, type Touched, type TextEdit } from '../editor/changes';

export function inInlineCode(line: string, position: number): boolean {
  return scanMarkdownLine(line.slice(0, position), null).inlineTicks !== 0;
}

export interface TransformResult { text: string; changes: number; edits: TextEdit[]; }

/** Pure-ish content transformation; no vault write. Kept exportable for tests. */
export function transformText(
  text: string, sourcePath: string, app: LinkContext, settings: LinkerSettings,
  touched?: Touched, only?: 'wiki' | 'youtube'
): TransformResult {
  const classify = only !== 'youtube' && settings.automaticWiki
    ? createLinkClassifier(sourcePath, app, settings) : undefined;
  let changes = 0;
  const textEdits: TextEdit[] = [];
  let result = '';
  for (const { source, line, from: pos, masked, block, hasComment } of scanMarkdownDocument(text)) {
    // Protection still scans the entire note. Unaffected lines need no
    // link matching. Include the end boundary for a typed URL delimiter.
    if (block || hasComment || !intersects({ from: pos, to: pos + line.length }, touched, true)) {
      result += source;
      continue;
    }
    const trailing = source.slice(line.length);

    let next = line;
    const lineEdits: TextEdit[] = [];
    if (classify) {
      const wiki = /(!?)\[\[([^\]\r\n]+)\]\]/g;
      const edits: { start: number; end: number; replacement: string }[] = [];
      for (const match of line.matchAll(wiki)) {
        const start = match.index;
        const end = start + match[0].length;
        if ((start > 0 && line[start - 1] === '\\') || masked.slice(start, end) !== match[0] ||
          !intersects({ from: pos + start, to: pos + end }, touched)) continue;
        // external: is a separate link namespace, never an attachment.
        if (match[2].startsWith('external:')) continue;
        const desired = classify(match[2]);
        // An explicit embed was a deliberate user choice: do not undo it.
        if (match[1] === '!' && desired === 'link') continue;
        const replacement = `${desired === 'embed' ? '!' : ''}[[${match[2]}]]`;
        if (replacement !== match[0]) edits.push({ start, end, replacement });
      }
      for (const edit of edits.reverse()) {
        next = next.slice(0, edit.start) + edit.replacement + next.slice(edit.end);
        // Wiki transformation only adds the embed marker. Keep all existing
        // characters (and cursor mappings) outside the edit.
        lineEdits.push({ from: pos + edit.start, to: pos + edit.start, insert: '!' });
        changes++;
      }
    }

    if (only !== 'wiki' && settings.automaticYouTube && masked === line && !next.includes('`')) {
      // Only a standalone URL/Markdown link becomes a media block. A URL in a
      // paragraph remains a normal hyperlink to avoid breaking prose.
      const standalone = /^(\s*)(<?https?:\/\/[^\s<>]+>?|\[[^\]\r\n]*\]\((https?:\/\/[^\s)]+)\))(\s*)$/.exec(next);
      if (standalone && intersects({ from: pos + standalone[1].length, to: pos + line.length - standalone[4].length }, touched, true)) {
        let candidate = standalone[3] || standalone[2];
        candidate = candidate.replace(/^</, '').replace(/>$/, '');
        const embed = youtubeEmbed(candidate);
        if (embed) {
          const replacement = `${standalone[1]}${embed}${standalone[4]}`;
          if (replacement !== next) {
            // Standalone YouTube replaces a single token, not surrounding
            // whitespace or unrelated lines. If another rule changed the
            // same line, fall back to a single edit of that line.
            if (lineEdits.length) {
              lineEdits.length = 0;
              lineEdits.push({ from: pos, to: pos + line.length, insert: replacement });
            } else {
              lineEdits.push({ from: pos + standalone[1].length,
                to: pos + line.length - standalone[4].length, insert: embed });
            }
            next = replacement;
            changes++;
          }
        }
      }
    }
    textEdits.push(...lineEdits.sort((a, b) => a.from - b.from));
    result += next + trailing;
  }
  return { text: result, changes, edits: textEdits };
}
