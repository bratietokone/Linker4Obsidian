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
async coordination and manual conversion integration. No third-party title
service, authentication cookies, credentials, scripts, or persistent URL cache.
Use original URL as destination. Failed/empty titles leave source unchanged.
Before enabling requests, enforce time, redirects, response bytes, bounded
concurrency/cache and destination policy (including DNS/redirect checks).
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
