import type { Behavior, Category, LinkerSettings } from '../settings/model';

/** The only vault context needed for classifying a Wiki link. */
export interface LinkContext {
  metadataCache: {
    getFirstLinkpathDest(target: string, sourcePath: string): { extension: string } | null;
  };
}

export const EXTENSIONS: Record<Exclude<Category, 'other'>, string[]> = {
  markdown: ['md', 'markdown'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'],
  pdf: ['pdf'],
  video: ['mp4', 'webm', 'mov', 'mkv', 'ogv'],
  audio: ['mp3', 'm4a', 'ogg', 'oga', 'wav', 'flac', 'opus']
};

function extensionList(value: string): Set<string> {
  return new Set(value.split(/[\s,;]+/).map(x => x.trim().replace(/^\./, '').toLowerCase()).filter(Boolean));
}

export function linkBehavior(target: string, sourcePath: string, app: LinkContext, settings: LinkerSettings): Behavior {
  const rawPath = target.split('|', 1)[0].split('#', 1)[0].trim();
  const decodedPath = rawPath.replace(/\\([\\[\]#|])/g, '$1');
  let ext = /\.([a-zA-Z0-9]+)$/.exec(decodedPath)?.[1]?.toLowerCase();
  if (!ext) {
    const linkedFile = app.metadataCache.getFirstLinkpathDest(decodedPath, sourcePath);
    if (linkedFile) ext = linkedFile.extension.toLowerCase();
  }
  if (!ext) return settings.rules.other;
  // Additional link extensions have priority over additional embed extensions.
  if (extensionList(settings.additionalLinkExtensions).has(ext)) return 'link';
  if (extensionList(settings.additionalEmbedExtensions).has(ext)) return 'embed';
  for (const [category, extensions] of Object.entries(EXTENSIONS)) {
    if (extensions.includes(ext)) return settings.rules[category as Category];
  }
  return settings.rules.other;
}
