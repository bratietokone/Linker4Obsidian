# Development roadmap

Current stable baseline: [0.6.0](https://github.com/bratietokone/Linker4Obsidian/releases/tag/0.6.0), published 2026-12-14. The maintainer agreed on the product direction below on 2026-12-14. This is a working plan, not a release schedule or blanket approval to implement every idea. No new release or version bump without separate maintainer approval.

## Product direction

Linker creates, converts, formats, analyzes and maintains links in Obsidian.
New features must directly support work with links to notes, attachments,
local files/folders or web resources. Preserve the existing fast commands and
opt-in automation; do not make everyday link insertion depend on a management
dashboard. Do not expand into a general file manager, image editor, note/tag
manager, web clipper, synchronization tool or graph replacement.

Build focused tools with reusable link-analysis components where justified.
A universal Link Manager or a standalone global audit dashboard is not a
current requirement. Design boundaries and extension points early; avoid
premature infrastructure or arbitrary file-size/line-count limits.

## Release 0.6.0 checkpoint

- Published from merge commit `edaf65f` after CI, 45/45 isolated Fedora E2E cases
  and a successful Community Preview on `0835656`.
- Published-release Community review: Completed; no blocking errors; main.js
  and styles.css attestations, dependency checks, obfuscation check and
  byte-for-byte main.js build verification passed.
- The maintainer confirmed the update through Obsidian and preservation of
  existing settings. Independent Windows/macOS and minimum-version tests
  remain outstanding. The final report did not include a separate network
  requests result.
- Remaining Community warnings are tracked in [Issue #9](https://github.com/bratietokone/Linker4Obsidian/issues/9#issuecomment-7704680191)
  and its [final release review comment](https://github.com/bratietokone/Linker4Obsidian/issues/9#issuecomment-7704966685).

## Technical work (historical refactoring baseline)

- [x] Record findings and acceptance criteria; regression tests first (PR #28, later integrated).
- [x] Shared conservative Markdown protection for tested cases (A02;
      complex renderer semantics remain a limitation).
- [x] Normalize settings and preserve existing data.json keys (A05).
- [x] Separate external path rules and operations from platform adapters;
      harden and test supported behavior (A04/A08/A11; OS limits remain).
- [x] Safe conversion plans and editor integration (A01/A03/A06/A07).
- [x] Extract settings UI, Wiki/YouTube rules, conversion and editor
      orchestration (A11; A12 settings search warning remains).
- [x] Measure performance on synthetic documents/vaults and improve hot
      paths only with evidence (A09/A10; bounded scope complete).
- [x] Extend regression suite; review coverage by critical behavior (A13).
      Cross-platform and minimum-version testing remain separate.
- [x] Isolated Fedora functional acceptance: 29 ordinary E2E, 2 native
      clipboard and 8 manual file checks including bulk conversion.
- [x] Independent Cheerio selector smoke and complete local setup record (PR #45; 64/64 E2E on the persistent Fedora test vault).
- [x] Validate refactoring in real Obsidian on Fedora and repeat audit.
- [ ] Expand OS/version coverage before claiming cross-platform compatibility.

## Functional work (separate design and approval)

1. Initial new-note processing ([#15](https://github.com/bratietokone/Linker4Obsidian/issues/15)): implemented for 0.6.0 with opt-in bounded importer processing; later updates to existing notes remain manual.
2. Auto Link Title: implemented for 0.6.0 with opt-in automatic network requests and explicit manual actions; see [design and limits](WEB_LINK_TITLES.md).
### Next directions

These four directions are agreed; their exact scope, implementation order,
UX and release allocation still require discussion. The maintainer expressed
particular interest in Link Cleaner and Link Formatting. Suggested first
design discussion: Link Cleaner, followed by Link Formatting. Technical
review fixes continue as a separate track rather than being forgotten or
mixed into unrelated feature changes.

| Direction | Intended practical value |
| --- | --- |
| Link Cleaner | Remove known tracking parameters without breaking functional URL parameters; conservative normalization and optional preview of existing links. Short URL expansion is a separate, explicitly authorized network feature. |
| Link Formatting | Extend existing link/title rules with configurable domain-based formatting (e.g. GitHub repositories/issues, YouTube, Wikipedia). Preserve custom labels and existing behavior unless a user chooses otherwise. General page-title fallback and explicit rule precedence should be designed. |
| Attachment Audit | Read-only discovery of attachments without detected references and links to missing attachments; evidence, exclusions, preview and reporting. Support standard Wiki/Markdown references and evaluate additional sources (properties, Canvas, HTML, Linker local links); disclose unsupported/dynamic sources. |
| External Link Maintenance | Check availability of existing Linker file/folder targets on demand; distinguish missing, inaccessible and ambiguous targets. Preview base-path changes and candidate repairs, including moved files; never assume a matching filename proves identity. |

### Shared link analysis

Reuse a narrow common representation of link occurrences, targets, source
locations, resolution results and uncertainty where the actual use cases
justify it. Separate parsing, resolution, classification, action planning
and UI; keep pure analysis independently testable. Do not replace Obsidian's
native backlink or graph tools. A whole-vault index, universal manager,
continuous background checks, web availability checking and cross-device
path mapping are possible later discussions, not approved implementation scope.

### Safety and interaction principles

- Manual analysis and maintenance are read-only by default. Keep existing
  automation settings and privacy defaults unchanged; any new automation
  must be separately designed and explicitly opt-in.
- No network requests just to enumerate URLs or remove known tracking
  parameters. Any expansion or remote check needs explicit consent and
  existing documented network-policy limits. Preserve functional parameters,
  signed/authentication URLs and fragments; ambiguous cases should be skipped
  or shown for review, not rewritten blindly.
- For existing-note/bulk changes, show a preview of exact edits, preserve
  unrelated text, labels and open editor buffers, revalidate stale plans and
  require confirmation. Do not automatically rewrite entire vaults.
- Absence of detected references is not proof that an attachment is unused.
  Missing or stale metadata and unhandled/dynamic references must be reported
  conservatively. Protect notes, Canvas, service/plugin files and user-defined
  exclusions; never delete external files.
- Cleanup, if separately approved after audit accuracy is established, moves
  only explicitly selected and freshly rechecked vault files to trash through
  the supported API. No automatic or permanent deletion. No cleanup when
  evidence is incomplete or a file has changed since review.
- Keep the existing desktop-only scope and Obsidian 1.8.7 minimum unless a
  separate compatibility decision is approved.

## Continuing Obsidian Community review work

[Issue #9](https://github.com/bratietokone/Linker4Obsidian/issues/9) remains the
source of truth for individual findings. Do not close it just because 0.6.0
passed moderation. Work in focused PRs with regression coverage and record
the outcome for each item.

- [x] Window timer compatibility: window API, lifecycle and Node regression
      tests; manual popout and new-note checks accepted (PR #46).
- [ ] Evaluate declarative settings API / search on Obsidian 1.13+ while
      preserving the old supported minimum. Legacy display remains intentional
      until a compatible approach is validated.
- [ ] Evaluate Obsidian createEl for the inert title-extraction template and
      safer HTML parsing alternatives. Preserve isolation and text-only output.
- [x] Ribbon CSS specificity without !important; CI and owner visual
      acceptance (PR #46). Repeat on minimum-version / other OS coverage.
- [ ] Reproduce Community-only unsafe TypeScript diagnostics; examine Node
      type resolution and Electron runtime boundaries. Fix real problems;
      document demonstrated false positives, not assumed ones.
- [ ] Investigate supported Electron alternatives to dynamic require while
      retaining manual fallback and existing external-path protections.
- [x] Control-character filtering preserved with exhaustive BMP parity tests;
      CI and 65/65 persistent-vault E2E accepted (PR #47).
- [ ] Retain narrow external filesystem access and explicit vault enumeration
      with documented behavior; verify limits during further changes.
- [ ] Expand native and minimum-version acceptance coverage. Keep the two
      resolved blocking lint rules enforced in CI; repeat Community review
      when preparing the next release.

Runtime warning cleanup (merged PR #46):

- Five timer sites now use browser window timers with numeric handles.
  CI and focused owner manual checks passed, including popout and new notes.
- Modal opening rejects with an Error in both synchronous and deferred
  failure paths. Regression coverage checks lock release and no writes.
- Native `createEl('template')` replaces direct element construction.
  The detached template parses untrusted HTML inertly and returns only
  normalized text; the `innerHTML` warning is intentionally retained until
  an equally isolated alternative is verified. Do not attach parsed nodes.
- The ribbon hide rule uses the native action class for specificity rather
  than `!important`. The owner reported normal desktop behavior.
- Desktop, minimum-version and renewed Community review acceptance remain
  separate; do not close #9 or mark the other findings resolved.

Control-character cleanup (merged PR #47):

- URL lexical validation explicitly rejects raw ASCII C0 controls and DEL
  before calling URL; whitespace and the existing forbidden punctuation
  remain rejected. C1 and percent-encoded input retain prior handling.
- Title normalization uses Unicode category Cc (C0, DEL and C1), with the
  same whitespace collapsing and bidi-mark removal order. Regression
  checks compare every BMP code unit and representative supplementary text
  against the former regex. No warnings suppressed and no validation
  relaxed. CI and 65/65 persistent-vault E2E passed.

Declarative settings candidate:

- The official dual-support path for minimum versions below 1.13 is used:
  [Obsidian migration guide](https://docs.obsidian.md/plugins/guides/migrate-declarative-settings).
  One shared set of rows supplies the original 1.8.7-compatible button-based
  tab and the indexed native definitions on 1.13+. External files and Link
  Cleaner are native pages, general settings remain on the root tab.
- The same controls, validation and plugin save/lifecycle callbacks are used
  in both renderers. Private custom rule entries are excluded from search.
  The explicit version guard protects calls to update(). No settings-data
  format or minimum-version change.
- Real desktop E2E on both the installed app and explicitly pinned 1.8.7,
  settings search and localized page navigation still require acceptance.

No blanket rule suppression or raising minAppVersion just to silence review.
Remaining warnings may be accepted with a specific technical justification,
not treated as proof of safety or automatically as defects.

## Engineering rules

Use small focused PRs; separate behavior-preserving moves from behavior changes
where feasible. Prefer logical module boundaries, not arbitrary line counts.
Avoid new dependencies unless justified. Preserve existing link formats,
settings, locales and Obsidian 1.8.7 compatibility. Keep development artifacts
and private data out of the repository. No GUI or system clipboard tests on
the ordinary desktop; use a dedicated VM without shared home/clipboard.
CI success alone does not establish native or E2E compatibility.

## Integration checkpoint

PRs #27–32 are combined in a dedicated integration candidate for CI and
isolated desktop acceptance. Individual green CI results are not proof
of compatibility. See [integration acceptance](INTEGRATION_TEST_PLAN.md).

## Module extraction checkpoint

The integrated CI passed at af143e9 (122 unit cases, all integration suites,
zero findings in both npm audits). The next candidate extracts Wiki and
YouTube rules, transformation, translation, settings UI and confirmation UI
without changing their behavior. See [module boundaries](ARCHITECTURE.md).
Desktop acceptance remains outstanding.

The manual conversion controller is now extracted as a separate module.
The preceding module extraction passed combined CI at b7dbd69 (123 unit
cases). The controller move retains the existing command and guard logic;
its CI passed (run 49161963538). The first isolated Fedora 45 VM run
passed all 20 existing desktop cases in 8.65 seconds at aa554cd; both
lockfile audits reported zero findings. Additional native and new regression
scenarios are still pending. See the integration acceptance record.

The automatic editor conversion listeners and per-view reentrancy guard
are now isolated in editor/automatic.ts. The registration order, live
settings lookup, manual-conversion guard and transformation behavior are
unchanged. CI passed at 44468dc; the subsequent desktop run includes this move.

A06 automatic editor source binding now uses Obsidian's public editorInfoField
and paste event context. Missing or stale context is ignored, including file
renames and editor replacement. Focused integration regressions and a split
pane controlled-paste E2E scenario are added. CI passed at 87076c1 (run 49168653969), and the remote isolated desktop
run passed 21/21 cases in 15.15 s.

A06/A12 Reading View event delegation now registers each workspace window,
removes listeners on close/unload and recognizes foreign-window elements.
Lifecycle integration cases and a real popout controlled-click scenario
are added. CI passed at a2008b2 (run 49169797233); the remote isolated desktop
run passed all 22 scenarios in 7.90 s, including the popout controlled click.

A07: automatic conversion ignores history undo/redo transactions. The direct
YouTube paste handler delegates multiple selections to Obsidian instead of
assuming a single replacement. Regression checks use actual CodeMirror
transaction annotations. Three additional desktop cases cover manual
conversion history, disjoint selection preservation and controlled
multi-selection paste. CI passed at 9afc448 (run 49170162665); remote desktop
acceptance passed 25/25 cases in 8.37 s.

A09/A10: added an opt-in synthetic performance benchmark and documented
its workload and limitations. Baseline collected at 421930b: see
[performance results](PERFORMANCE.md). First optimization caches parsed
external links by immutable document identity; full rescans remain on text
changes. CI 49170842113, benchmark and 25/25 desktop tests passed at
c6e9342; cursor median at 10,000 lines fell from 19.576 to 0.074 ms.
Second optimization remaps external ranges for narrowly defined neutral-line
edits, otherwise rescans. CI 49171278317 and 25/25 desktop tests passed at
8043b70; neutral edit median at 10,000 lines fell to 0.199 ms.
Final bounded optimization prepares extension overrides once per transform
and avoids link matching on untouched lines. Full protection scan remains.
CI 49171739696, final benchmark and 25/25 desktop tests passed at 13aff3c.
A09/A10 bounded optimization complete; further work deferred unless
practical usage justifies it. Final audit found one remaining manual
same-line edit envelope: use confirmed exact transformation edits instead.
CI 49172220222 and all 26 desktop cases passed at 1055e56 (8.39 s).
A07 correction accepted. Added three whole-vault native scenarios (apply,
cancel and stale closed note), using an isolated attachment extension and
checking that the preview contains only the intended fixtures. CI
49172615045 and all 29 desktop cases passed at b49913b (9.89 s).
Separate opt-in native clipboard suite passed at 296d27a (CI 49173034595;
2/2 in 3.51 s). All eight native file picker/open/reveal manual checks
passed as reported by the maintainer at 908b62d; CI 49173355854 passed.
Planned Fedora functional acceptance complete. See acceptance record for
remaining compatibility and dependency-smoke coverage. No merge or release
without explicit approval.
