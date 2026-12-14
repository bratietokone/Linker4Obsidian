import { normalizeWebTitle } from './format';

/** Parse into inert template contents, never insert the received nodes into
 * the live document. Unlike parsing a normal HTML document, a template
 * keeps subresources and scripts inert. Return only normalized text. */
export function extractWebTitle(html: string): string | null {
  const template = document.createElement('template');
  // This is an inert HTML parser, not a rendered DOM sink. No node from
  // template.content is attached to the document or returned to the caller.
  // eslint-disable-next-line no-unsanitized/property -- Parse untrusted HTML only in an inert, detached template; return text and never attach parsed nodes.
  template.innerHTML = html;
  const root = template.content;
  const title = normalizeWebTitle(root.querySelector('title')?.textContent ?? '');
  if (title) return title;
  for (const key of ['og:title', 'twitter:title']) {
    for (const meta of Array.from(root.querySelectorAll('meta'))) {
      const property = meta.getAttribute('property')?.trim().toLowerCase();
      const name = meta.getAttribute('name')?.trim().toLowerCase();
      if (property !== key && name !== key) continue;
      const value = normalizeWebTitle(meta.getAttribute('content') ?? '');
      if (value) return value;
    }
  }
  return null;
}
