import { BUILTIN_RULES, type CleanerRule } from './rules';

export interface CleanerSettings {
  enabled: boolean;
  cleanOnPaste: boolean;
  disabledBuiltinIds: string[];
  excludedDomains: string[];
  customRules: CleanerRule[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function own(value: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
}
function list(value: unknown, valid: (s: string) => boolean): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((s): s is string => typeof s === 'string')
    .map(s => s.trim().toLowerCase()).filter(valid))];
}
export function validDomain(s: string): boolean {
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(s);
}
export function validPattern(s: string): boolean {
  return /^[a-z0-9_.~-]+\*?$/.test(s);
}
export function parseList(text: string): string[] {
  return [...new Set(text.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
}
export function normalizeCleanerSettings(value: unknown): CleanerSettings {
  const saved = record(value);
  const customRules: CleanerRule[] = [];
  const ids = new Set(BUILTIN_RULES.map(rule => rule.id));
  const raw = own(saved, 'customRules');
  if (Array.isArray(raw)) for (const item of raw as unknown[]) {
    const rule = record(item);
    const id = own(rule, 'id');
    const domains = own(rule, 'domains');
    const remove = own(rule, 'remove');
    const keep = own(rule, 'keep');
    if (typeof id !== 'string' || !/^custom-[a-z0-9-]+$/.test(id) || ids.has(id)) continue;
    // Never broaden a malformed domain scope to all sites.
    if (!Array.isArray(domains) || !domains.every(s => typeof s === 'string' && validDomain(s.trim().toLowerCase()))) continue;
    if (!Array.isArray(remove) || !remove.every(s => typeof s === 'string' && validPattern(s.trim().toLowerCase()))) continue;
    if (keep !== undefined && (!Array.isArray(keep) || !keep.every(s => typeof s === 'string' && validPattern(s.trim().toLowerCase())))) continue;
    const r = list(remove, validPattern), k = list(keep, validPattern);
    if (!r.length && !k.length) continue;
    ids.add(id);
    customRules.push({ id, domains: list(domains, validDomain), remove: r, keep: k });
  }
  return { enabled: own(saved, 'enabled') === true,
    cleanOnPaste: own(saved, 'cleanOnPaste') === true,
    disabledBuiltinIds: list(own(saved, 'disabledBuiltinIds'), s => BUILTIN_RULES.some(r => r.id === s)),
    excludedDomains: list(own(saved, 'excludedDomains'), validDomain), customRules };
}

/** Only rule configuration affects an explicit cleaning preview. */
export function cleaningRuleKey(settings: CleanerSettings): string {
  return JSON.stringify([settings.enabled, settings.disabledBuiltinIds, settings.excludedDomains, settings.customRules]);
}
