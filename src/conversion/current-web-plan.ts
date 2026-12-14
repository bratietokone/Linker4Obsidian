import type { TextEdit } from '../editor/changes';
import type { LinkerSettings } from '../settings/model';
import type { LinkContext } from '../wiki-links/rules';
import { collectWebLinks, type WebLinkCandidate } from '../web-links/candidates';
import { titleRequestUrl } from '../web-links/network-policy';
import { formatWebLink } from '../web-links/format';
import { transformText, type TransformResult } from './transform';

export interface CurrentCategories { wiki: boolean; youtube: boolean; web: boolean; }
export interface CurrentCounts { wiki: number; youtube: number; web: number; }
export interface CurrentOptions {
  counts: CurrentCounts;
  links: WebLinkCandidate[];
}
export interface CurrentSelection {
  categories: CurrentCategories;
  titleEdits: TextEdit[];
  failed: number;
}
export interface CurrentTitleProvider { getTitle(url: string): Promise<string | null>; }

/** The initial category counts require no network access. Eligible YouTube
 * embeddings keep priority even if the user deselects that category. */
export function currentOptions(text: string, path: string, app: LinkContext, settings: LinkerSettings): CurrentOptions {
  const wiki = transformText(text, path, app, settings, undefined, 'wiki');
  const youtube = transformText(text, path, app, settings, undefined, 'youtube');
  const links = settings.currentNoteWebTitles ? collectWebLinks(text).filter(link =>
    titleRequestUrl(link.url) !== null &&
    !youtube.edits.some(edit => edit.from < link.to && edit.to > link.from)) : [];
  return { counts: { wiki: wiki.changes, youtube: youtube.changes, web: links.length }, links };
}

/** Limit submission to three workers, even for a long imported note.
 * Cancelled workers never start another request. In-flight native requests
 * cannot be aborted, but their results are discarded by the caller. */
export async function resolveCurrentTitles(links: WebLinkCandidate[], titles: CurrentTitleProvider,
  current: () => boolean, progress: (done: number, total: number) => void): Promise<{ titleEdits: TextEdit[]; failed: number }> {
  let index = 0, done = 0, failed = 0;
  const titleEdits: TextEdit[] = [];
  const worker = async () => {
    while (current() && index < links.length) {
      const link = links[index++];
      let replacement: string | null = null;
      try {
        const title = await titles.getTitle(link.url);
        if (title) replacement = formatWebLink(link.url, title);
      } catch { /* Leave the original URL intact. */ }
      if (!current()) return;
      if (replacement && replacement !== link.source)
        titleEdits.push({ from: link.from, to: link.to, insert: replacement });
      else failed++;
      progress(++done, links.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, links.length) }, worker));
  return { titleEdits: titleEdits.sort((a, b) => a.from - b.from), failed };
}

/** Keep all edits in original-note coordinates. Recompute local conversion
 * rules on apply, but never perform additional title requests on apply. */
export function selectedCurrentResult(text: string, path: string, app: LinkContext,
  settings: LinkerSettings, selection: CurrentSelection): TransformResult {
  const local = transformText(text, path, app, {
    ...settings,
    automaticWiki: settings.automaticWiki && selection.categories.wiki,
    automaticYouTube: settings.automaticYouTube && selection.categories.youtube
  });
  const edits = [...local.edits, ...(selection.categories.web ? selection.titleEdits : [])]
    .sort((a, b) => a.from - b.from || a.to - b.to);
  let position = 0;
  let output = '';
  for (const edit of edits) {
    if (edit.from < position || edit.to < edit.from || edit.to > text.length)
      throw new Error('Overlapping current-note conversion edits');
    output += text.slice(position, edit.from) + edit.insert;
    position = edit.to;
  }
  return { text: output + text.slice(position), changes: local.changes +
    (selection.categories.web ? selection.titleEdits.length : 0), edits };
}
