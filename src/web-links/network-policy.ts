import { isIP } from 'node:net';
import { parseWebUrl } from './candidates';

/** Conservative lexical screening, NOT a network isolation guarantee.
 * Obsidian owns DNS resolution and redirects. A public-looking hostname
 * may still resolve or redirect to a private destination. */
export function titleRequestUrl(value: string): string | null {
  const url = parseWebUrl(value);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const literal = host.replace(/^\[|\]$/g, '');
  if (isIP(literal) || !host.includes('.') ||
      /(?:^|\.)(?:localhost|local|lan|internal|home|localdomain|onion)$/.test(host) ||
      /(?:^|\.)home\.arpa$/.test(host)) return null;
  url.hash = '';
  return url.href;
}
