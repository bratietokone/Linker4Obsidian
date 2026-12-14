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

### Stage 3 acceptance

The operator ran the full isolated Fedora desktop suite at commit 543b0ee:
9/9 files, 36/36 tests passed (19.44 s). The new synthetic-response E2E
exercised the actual HTML parser and asynchronous editor range mapping.
The operator subsequently reported that the separate manual test vault
checks with real websites and clipboard insertion worked. No detailed
per-case log was supplied; this records the aggregate report, not a
measured result for each site or proof of network isolation.

## Stage 4 — explicit single-link actions

- Fetch title for a plain URL/autolink under the editor cursor or within a
  single selection. Refresh title for a supported existing inline Markdown
  link, bypassing cached success (an already outstanding request may be shared).
- Commands work with automatic paste disabled. Optional context-menu entries
  default on and show only the applicable action. Checking availability or
  opening the menu never starts a request. No new request implementation.
- Refresh replaces only the label text; preserves the exact destination and
  supported quoted Markdown title attribute. Images, references, Wiki-links,
  protected Markdown, ambiguous syntax and rejected lookup hosts are excluded.
- A conservative full-note snapshot and originating single source editor
  identity guard explicit actions; intervening edits, history changes,
  file switches, renames, multiple views and unload invalidate results.
  Automatic paste retains its independent finer-grained range tracking.
- Current-note ribbon expansion remains pending. New CI cases and controlled
  desktop E2E cover command and menu availability, request freshness, label
  replacement and stale results. Real context-menu UI needs manual validation.

### Stage 4 acceptance

At c7ba646 the Fedora desktop suite passed 9/9 files, 37/37 tests (19.77 s).
The operator confirmed the manual command/context-menu checks worked. The
initial Russian labels were expected because the test vault explicitly set
Russian; the independent language setting was explained and accepted.

## Stage 5 — current-note ribbon and command

- Separate opt-in currentNoteWebTitles setting (default off). Existing ribbon
  and current-note command share it. No change to whole-vault or importer
  conversion. When eligible URLs exist, list the nonempty categories with
  counts and let the user choose before any network request; otherwise keep
  the existing direct preview. The initial checkboxes are selected by default.
- Eligible YouTube embeds retain priority, even if deselected in the category
  dialog; the title category never updates existing labels. Cancel stops
  queued lookup submission and prevents writes; native in-flight requests
  cannot be aborted. Show lookup progress and actual failed-title count.
- Final preview uses the successful title edits in original coordinates and
  recomputed selected local rules. Apply rechecks the note fingerprint,
  settings, editor/file identity and reading-view atomic write guard; no
  network requests at apply. On failure retain the original URL.
- Mixed category selection, consent, cancellation, partial failure, and
  source/reading view behavior require CI and desktop acceptance. No release
  or merge yet.

### Stage 5 desktop regression coverage

The new isolated current-web-conversion E2E suite adds eight scenarios:
category counts and selection cancellation (including disabled Continue),
local-only selection, progress and cancellation during title retrieval,
final preview cancellation, mixed source and reading-view apply with
partial lookup failure, stale source snapshot rejection, and whole-vault
conversion without web requests. Uses actual Obsidian modal controls and
synthetic transport responses, never real external sites or the clipboard.
CI at 9306dc2 passed before adding this suite. Desktop execution of the
new suite and visual acceptance remain pending.

First Fedora run at 00d2da2: 44/45 tests passed in 22.33 s; seven of eight
new scenarios passed. The vault scenario rejected its unexpected preview
scope before applying. The original assertion did not print the actual
count, so the precise cause is unconfirmed. Isolate attachment extensions
per scenario to avoid eligibility leaking between shared-vault fixtures;
retain exact scope verification and report count-only diagnostics. No
production conversion behavior changed. Rerun required.

### Stage 5 acceptance and dialog refinement

Fedora E2E at c725f53 passed 10/10 files, 45/45 tests (21.87 s), including
all eight current-note scenarios. The operator confirmed mixed conversion
with real sites worked and requested clearer category explanations.
The agreed UI refinement preserves native Obsidian controls: heading
"Process current note", counts in category names, localized descriptions,
explicit preview and network/failure explanations, and "Prepare preview"
as the primary action. All four locales and existing E2E assertions are
updated. No conversion or network behavior changed. The revised dialog
requires CI and desktop verification.

## Final acceptance and audit (2026-12-14)

- Tested runtime head bb79023: CI run 49303908665 passed (typecheck,
  lint with 0 errors and 14 warnings, reproducible build, unit and
  integration tests, harness checks). Gitleaks reported no leaks;
  root and E2E npm audit each reported zero known vulnerabilities.
- Fedora desktop E2E: 10/10 suites, 45/45 tests, 22.61 s. Operator
  confirmed the revised native category dialog visually acceptable.
  Earlier real-site automatic, explicit, and mixed-note tests accepted.
- No new dependencies, no lockfile or version change. No new release.
  All four README languages distinguish the unreleased feature from 0.5.1,
  document opt-in controls and destination requests, and include unreleased
  changelog entries. Release version selection remains separate.
- Remaining limitations: conservative Markdown scanner, native request
  cancellation/download/DNS/redirect limits, no cross-platform or minimum
  Obsidian-version desktop retest in this stage. Cancelling a note operation
  stops its workers from submitting additional lookups and prevents writes;
  requests already submitted to the shared service can still complete.
  A plugin reload cannot abort requests from the previous service instance.
  Manual snapshot checks are intentionally conservative. Performance on
  very large pasted documents and many URLs has not been benchmarked.
- Lint warnings include existing settings search compatibility, timers,
  ribbon style assignment, control-character validation regexes, and inert
  template HTML extraction. The HTML template remains detached; remote
  markup is not attached to the live DOM. No runtime changes made during
  this documentation pass; final docs commit needs CI before merging.
