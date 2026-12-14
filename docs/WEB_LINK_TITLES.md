# Web link titles — agreed behavior and implementation plan

## Scope

- Automatic mode is opt-in. Process complete plain HTTP(S) URLs in pasted text,
  including multiple URLs and prose, without an arbitrary text-length cutoff.
  Preserve already labeled links, local links, protected Markdown and unrelated
  text. Manual typing does not trigger title fetches.
- A single pasted URL over selected plain text should use that text as its
  label rather than replace it with a fetched title.
- Keep existing automatic YouTube embedding precedence where applicable.
- Manual single-link fetch/refresh commands and optional editor context-menu
  entries work independently of the automatic paste toggle.
- Extend the existing current-note command/ribbon, not the entire-vault
  command. A separate setting controls whether title retrieval participates.
  For mixed conversions, select categories before initiating title requests;
  show actual successful changes in the final confirmation. Preserve the
  existing simpler confirmation if no network category is selected.
- Do not initiate web requests on vault create/modify, startup, background
  import, sync, or whole-vault conversion. Explicit current-note action
  covers imported notes.

## Boundaries and safety

Separate candidate discovery/formatting, title extraction, transport, editor
async coordination and manual conversion integration. No third-party title service, explicitly supplied authentication cookies or
credentials, script execution, or persistent URL cache.
Use original URL as destination. Failed/empty titles leave source unchanged.
Use Obsidian's native requestUrl API. Bound caller waiting, concurrent
requests, parsed bytes and cache; the API does not expose hard network
cancellation, streaming byte limits or per-redirect/DNS connection checks.
No vault writes from network callbacks without validating file identity,
document/ranges and settings; do not overwrite intervening edits or undo.

Title preference: HTML title, og:title, twitter:title. Treat remote titles
as untrusted plain text. Automatic failure stays quiet; explicit commands
report failure. Four existing locales and deterministic fixture tests.

## Stage 1

Pure candidate discovery and safe Markdown formatting, with independently
bundled Node regression tests. No runtime registration or network requests,
no settings migrations. The current line-oriented Markdown scanner is
conservative, not full CommonMark: ambiguous URL punctuation, bracketed
syntax, raw HTML and unsupported URI syntax may be skipped. Expand coverage
with real editor cases before enabling the feature. Transport policy,
title extraction, user-visible workflows and desktop testing are pending.

## Stage 2 — native request service

- Use Obsidian `requestUrl` with GET, HTML Accept header and explicit status
  handling; no additional HTTP libraries or title service. Use native inert
  HTML template parsing and extract only text. Remote DOM nodes are never
  attached to the live document. HTML title, Open Graph, then Twitter title.
- 10-second wait per started request, maximum 3 actual outstanding requests,
  2 MiB maximum response parsed, 256 successful titles in memory for 30 minutes,
  no automatic retries. Duplicate URLs share a request; fragments are omitted
  from the fetch/cache key, not the eventual Markdown destination. Explicit
  refresh bypasses cache. If all occupied slots time out, queued requests
  fail quietly rather than accumulating indefinitely. Late results are ignored.
- The 10-second wait does NOT abort the underlying request; occupied slots
  remain occupied until completion. The 2 MiB limit is checked after the
  response is received; it does NOT limit downloaded bytes. API-managed
  redirect behavior, DNS resolution and ambient network state are not under
  Linker's control. No guarantee against a public-looking hostname resolving
  or redirecting to a private address. Block literal IPs (including public
  IPs), single-label hosts, common local suffixes and URL userinfo before any
  request. This is intentionally conservative lexical screening, not SSRF
  isolation. HTTP(S) links rejected for lookup remain untouched. Only explicit
  user actions and opt-in paste may initiate network requests in later stages.
- No runtime wiring yet; service tests use synthetic responses and a mocked
  parser interface. Real HTML parser behavior and end-to-end editor flows
  still require dedicated desktop tests.

## Stage 3 — opt-in editor paste coordination

- Process only CodeMirror document transactions annotated input.paste in
  the focused originating Markdown editor. Normal insertion is not delayed.
  Preserve selection text as a label for one pasted URL, without fetching.
- Map outstanding URL ranges through unrelated edits; invalidate on edits
  intersecting the token, history navigation, changed file identity, disabled
  setting or unload. Re-scan exact tokens and protected Markdown before
  dispatching precise edits, preserving the original URL on failure.
- Existing automatic Wiki/YouTube processing remains independent. Eligible
  automatic YouTube embedding takes precedence; no title work on note import,
  vault writes, manual typing, or already labeled links. Manual conversion
  busy state prevents asynchronous title application during confirmation.
- A three-worker editor queue validates jobs before submission to the shared
  service. Disabling the toggle drops waiting jobs and ignores late replies;
  already issued requestUrl calls cannot be aborted. History undo/redo never
  initiates a request. Auto-title edits are separate undoable transactions.
- Native paste behavior and editor lifetime need real desktop acceptance;
  controlled E2E uses synthetic annotated transactions and fixture HTML, not
  actual system clipboard contents or external network access.
