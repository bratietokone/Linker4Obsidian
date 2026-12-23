import { parseWebUrl } from './candidates';

/** HTML title text is untrusted. Keep it a literal, single-line link label;
 * do not allow it to add Markdown syntax or invisible control characters. */
export function normalizeWebTitle(value: string): string {
  // Unicode category Cc is exactly the C0 and C1 control ranges (including DEL).
  return value.replace(/[\p{Cc}\s]+/gu, ' ')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim();
}

export function formatWebLabel(title: string): string | null {
  const label = normalizeWebTitle(title);
  return label ? label.replace(/[\\[\]*_~\x60!<>&|]/g, '\\$&') : null;
}

export function formatWebLink(url: string, title: string): string | null {
  if (!parseWebUrl(url)) return null;
  const escaped = formatWebLabel(title);
  if (!escaped) return null;
  // Angle destinations preserve URLs containing balanced or unbalanced
  // parentheses without modifying the original URL.
  const destination = /[()]/.test(url) ? '<' + url + '>' : url;
  return '[' + escaped + '](' + destination + ')';
}
