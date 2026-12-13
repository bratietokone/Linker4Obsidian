import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export type ExternalFormat = 'markdown' | 'wiki';
export type ExternalOpenMode = 'open' | 'reveal';
export type ExternalKind = 'file' | 'directory';

export interface ExternalConfig {
  externalEnabled: boolean;
  externalFormat: ExternalFormat;
  externalOpenMode: ExternalOpenMode;
}

function invalidControlChars(text: string): boolean {
  return [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

/** Lexical validation only. A drive or POSIX mount can still be remote. */
export function normalizeLocalPath(candidate: string, platform = process.platform): string | null {
  if (!candidate || invalidControlChars(candidate)) return null;
  if (platform === 'win32') {
    // Reject UNC/device namespaces, drive-relative and current-drive paths.
    if (!/^[a-z]:[\\/]/i.test(candidate)) return null;
    // Reject alternate data streams, device aliases and ambiguous Win32 names.
    const components = candidate.slice(3).split(/[\\/]/);
    for (const component of components) {
      if (!component || component === '.' || component === '..') continue;
      if (/[<>:"|?*]/.test(component) || /[. ]$/.test(component) ||
          /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/i.test(component)) return null;
    }
    return path.win32.normalize(candidate);
  }
  // Reject double-slash host-like paths before normalization can hide them.
  if (!candidate.startsWith('/') || candidate.startsWith('//')) return null;
  return path.posix.normalize(candidate);
}

/** Only explicit local absolute paths and hostless/localhost file URIs. */
export function resolveExternalTarget(target: string): string | null {
  if (invalidControlChars(target)) return null;
  const value = target.trim();
  if (value.startsWith('external:')) {
    try { return normalizeLocalPath(decodeURIComponent(value.slice('external:'.length))); }
    catch { return null; }
  }
  if (!/^file:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:' || (url.hostname && url.hostname !== 'localhost') ||
        url.search || url.hash) return null;
    return normalizeLocalPath(fileURLToPath(url));
  } catch { return null; }
}

export function isExternalWikiTarget(target: string): boolean {
  return target.startsWith('external:');
}

export function createExternalLink(absolutePath: string, label: string, format: ExternalFormat): string {
  const candidate = normalizeLocalPath(absolutePath);
  if (!candidate) throw new Error('A local absolute path is required.');
  const fileName = path.basename(candidate) || candidate;
  const title = (label.trim() || fileName).replace(/[\r\n]/g, ' ').trim();
  if (format === 'markdown') {
    const safeLabel = title.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
    return '[' + safeLabel + '](<' + pathToFileURL(candidate).href + '>)';
  }
  // Preserve POSIX backslashes; only Windows uses them as separators.
  const readablePath = process.platform === 'win32' ? candidate.replace(/\\/g, '/') : candidate;
  const wikiPath = readablePath.replace(/%/g, '%25')
    .replace(/\\/g, '%5C').replace(/\|/g, '%7C').replace(/\[/g, '%5B')
    .replace(/\]/g, '%5D').replace(/#/g, '%23').replace(/\x60/g, '%60')
    .replace(/ +$/, spaces => '%20'.repeat(spaces.length));
  const safeAlias = title.replace(/\|/g, '¦').replace(/\]/g, ')');
  return '[[external:' + wikiPath + '|' + safeAlias + ']]';
}

export function readExternalLinkFromWiki(value: string): { target: string; label: string } | null {
  if (!isExternalWikiTarget(value)) return null;
  const separator = value.indexOf('|');
  const target = separator < 0 ? value : value.slice(0, separator);
  const resolved = resolveExternalTarget(target);
  if (!resolved) return null;
  return { target, label: (separator < 0 ? path.basename(resolved) : value.slice(separator + 1)) || resolved };
}

export function isExecutablePath(filename: string): boolean {
  return /\.(exe|com|bat|cmd|ps1|sh|desktop|app|appimage|command|bin|msi|scr|jar|run|lnk|url|vbs|vbe|wsf|hta|reg|scpt|applescript|cpl|msc|msp|pif|ws|wsh)$/i.test(filename);
}
