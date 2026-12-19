export interface CleanerRule {
  readonly id: string;
  /** Empty list means all hosts. Otherwise exact host or its subdomains. */
  readonly domains: readonly string[];
  readonly remove: readonly string[];
  readonly keep?: readonly string[];
}

export const BUILTIN_RULES: readonly CleanerRule[] = [
  { id: 'tracking', domains: [], remove: ['utm_*', 'fbclid', 'gclid', 'msclkid', 'dclid'] },
  { id: 'youtube-share', domains: ['youtube.com', 'youtu.be'], remove: ['si'] },
];

export interface CleanerOptions {
  readonly disabledBuiltinIds?: readonly string[];
  readonly excludedDomains?: readonly string[];
  readonly customRules?: readonly CleanerRule[];
}

export function matchesDomain(host: string, domain: string): boolean {
  const normalized = domain.trim().toLowerCase().replace(/\.$/, '');
  return normalized.length > 0 && (host === normalized || host.endsWith('.' + normalized));
}

export function matchesParameter(name: string, pattern: string): boolean {
  const key = pattern.trim().toLowerCase();
  if (!key || key === '*') return false;
  return key.endsWith('*') ? name.startsWith(key.slice(0, -1)) : name === key;
}
