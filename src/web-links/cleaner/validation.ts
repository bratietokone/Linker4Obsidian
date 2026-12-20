import { parseList, validDomain, validPattern } from './settings';
import type { CleanerRule } from './rules';

export type CleanerIssueCode =
  | 'cleanerDomainInvalid' | 'cleanerDomainProtocol' | 'cleanerDomainPath'
  | 'cleanerDomainWildcard' | 'cleanerDomainPort'
  | 'cleanerPatternInvalid' | 'cleanerPatternAll' | 'cleanerPatternValue' | 'cleanerPatternWildcard';

export interface CleanerFieldIssue {
  readonly value: string;
  readonly code: CleanerIssueCode;
}

function domainIssue(value: string): CleanerIssueCode {
  if (value.includes('://')) return 'cleanerDomainProtocol';
  if (/[/?#]/.test(value)) return 'cleanerDomainPath';
  if (value.includes('*')) return 'cleanerDomainWildcard';
  if (value.includes(':')) return 'cleanerDomainPort';
  return 'cleanerDomainInvalid';
}

function patternIssue(value: string): CleanerIssueCode {
  if (value === '*') return 'cleanerPatternAll';
  if (/[=?&]/.test(value)) return 'cleanerPatternValue';
  if (value.includes('*') && (value.indexOf('*') !== value.length - 1)) return 'cleanerPatternWildcard';
  return 'cleanerPatternInvalid';
}

/** Keep the existing accepted syntax; explain rejected tokens using their original spelling. */
export function validateCleanerField(text: string, kind: 'domain' | 'pattern') {
  const values = parseList(text);
  const valid = kind === 'domain' ? validDomain : validPattern;
  const classify = kind === 'domain' ? domainIssue : patternIssue;
  const original = new Map<string, string>();
  for (const raw of text.split(',')) {
    const value = raw.trim();
    const normalized = value.toLowerCase();
    if (!original.has(normalized)) original.set(normalized, value);
  }
  const issues: CleanerFieldIssue[] = values.filter(value => !valid(value))
    .map(value => ({ value: original.get(value) ?? value, code: classify(value) }));
  return { values, issues };
}

export function validateCleanerDraft(id: string, domainsText: string, removeText: string, keepText: string) {
  const domains = validateCleanerField(domainsText, 'domain');
  const remove = validateCleanerField(removeText, 'pattern');
  const keep = validateCleanerField(keepText, 'pattern');
  const empty = !remove.values.length && !keep.values.length;
  const rule: CleanerRule | null = empty || domains.issues.length || remove.issues.length || keep.issues.length
    ? null : { id, domains: domains.values, remove: remove.values, keep: keep.values };
  return { domains, remove, keep, empty, rule };
}
