import { parseWebUrl } from '../candidates';
import { BUILTIN_RULES, matchesDomain, matchesParameter, type CleanerOptions } from './rules';

export interface CleanResult {
  readonly url: string;
  readonly removed: readonly string[];
  readonly status: 'cleaned' | 'unchanged' | 'excluded' | 'protected' | 'invalid';
}

// Conservative guard, not a guarantee of detecting every signed URL.
function sensitive(name: string): boolean {
  return /^(?:x-amz-|x-goog-|x-ms-)/.test(name) ||
    /^(?:sig|signature|token|access_token|auth|authorization|key|api_key|apikey|expires|expiry|credential|policy|key-pair-id|code|state|samlrequest|samlresponse|oauth_token|se|sp|sv|sas)$/.test(name);
}

export function cleanWebUrl(source: string, options: CleanerOptions = {}): CleanResult {
  const unchanged = (status: CleanResult['status']): CleanResult => ({ url: source, removed: [], status });
  const parsed = parseWebUrl(source);
  if (!parsed) return unchanged('invalid');
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (options.excludedDomains?.some(domain => matchesDomain(host, domain))) return unchanged('excluded');
  const hash = source.indexOf('#');
  const end = hash < 0 ? source.length : hash;
  const query = source.indexOf('?');
  if (query < 0 || query >= end) return unchanged('unchanged');
  const parts = source.slice(query + 1, end).split('&');
  // Do not interpret alternate separators, malformed encoding or empty fields.
  if (parts.some(part => !part || part.includes(';'))) return unchanged('protected');
  const names: string[] = [];
  for (const part of parts) {
    try {
      // Validate the entire field without reserializing it.
      decodeURIComponent(part);
      const name = decodeURIComponent(part.split('=', 1)[0].replace(/\+/g, ' ')).toLowerCase();
      if (!name || sensitive(name)) return unchanged('protected');
      names.push(name);
    } catch { return unchanged('protected'); }
  }
  const rules = [
    ...BUILTIN_RULES.filter(rule => !options.disabledBuiltinIds?.includes(rule.id)),
    ...(options.customRules ?? []),
  ].filter(rule => !rule.domains.length || rule.domains.some(domain => matchesDomain(host, domain)));
  const removed: string[] = [];
  const kept = parts.filter((_, index) => {
    const name = names[index];
    if (rules.some(rule => rule.keep?.some(pattern => matchesParameter(name, pattern)))) return true;
    if (!rules.some(rule => rule.remove.some(pattern => matchesParameter(name, pattern)))) return true;
    removed.push(name);
    return false;
  });
  if (!removed.length) return unchanged('unchanged');
  return { url: source.slice(0, query) + (kept.length ? '?' + kept.join('&') : '') + source.slice(end),
    removed, status: 'cleaned' };
}
