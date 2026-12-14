import { requestUrl } from 'obsidian';
import { extractWebTitle } from './extract';
import { WebTitleService } from './service';

/** Native Obsidian transport. No custom cookies, credentials, proxy or
 * third-party title service. Redirects and actual request lifetime are
 * owned by Obsidian; the service limits waiting and subsequent parsing. */
export function createWebTitleService(): WebTitleService {
  return new WebTitleService(url => requestUrl({
    url, method: 'GET', throw: false,
    headers: { Accept: 'text/html, application/xhtml+xml' }
  }), extractWebTitle);
}
