# Code audit — 2026-12-13

Baseline: main at `5528f15ecbcd9a0101c49f4a09f7d51367811d22` (version 0.5.1).
Scope: static review of source, tests, build and previously reported community
findings. This is not a security certification or a performance benchmark.
Issues [#9](https://github.com/bratietokone/Linker4Obsidian/issues/9) and [#16](https://github.com/bratietokone/Linker4Obsidian/issues/16) remain relevant.

## Findings and acceptance criteria

| ID | Priority | Finding | Acceptance |
| --- | --- | --- | --- |
| A01 | P1 | Confirmation recomputes transformations against changed content or settings, so the preview can become stale. | Reject or re-preview stale plans; preserve fresh data with vault.process and editor-aware writes. |
| A02 | P1 | Incomplete Markdown protection; divergent comment/fence handling in transformText and external decorations. | Regression tests for native and HTML comments, code, frontmatter, nested/indented fences and multiline spans; shared rules where practical. |
| A03 | P1 | Editor changes use an envelope around multiple disjoint ranges. | Only transform actually touched links; preserve other links and selections. |
| A04 | P1 | External path handling needs review for special files, platform-specific paths, symlink/TOCTOU and launcher behavior. | Consistent validation on create/open, reject unsupported targets, platform-specific regressions; document residual OS limits. |
| A05 | P1 | Loaded settings are cast without runtime validation. | Normalize malformed fields and preserve valid older settings, defaults and keys. |
| A06 | P2 | Editor logic uses global active file; popout and split editors need verification. | Resolve the originating editor/file, test multi-editor behavior. |
| A07 | P2 | Entire editor buffers are replaced and confirmation operations can overlap. | Minimal edits, cursor/selection and undo regression checks; guard duplicate operations. |
| A08 | P2 | Picker rejection can escape; link path/label round trips need tests. | Graceful fallback and exact supported path/label round trips. |
| A09 | P2 | External decoration rebuilds parse entire documents on selection changes; live transforms scan entire documents. | Measure synthetic workloads before optimizing; avoid redundant scans without changing output. |
| A10 | P3 | Extension sets rebuilt per link; sequential vault scan; no progress/cancellation. | Measure first, cache rules as appropriate and design cancellable scan. |
| A11 | P2 | main.ts and externalLinks.ts mix responsibilities. | Incremental extraction by purpose, no arbitrary file-length rule or gratuitous abstractions. |
| A12 | P2 | Three lint warnings at baseline. | Remove unused import; investigate popout document handling and settings API without raising minAppVersion. |
| A13 | P2 | Regression gaps: whole-vault apply/cancel, stale plans, multi-editor, OS shell, Markdown edge cases. | Add focused unit/integration coverage and actual desktop cases in isolated VM. |

P1/P2/P3 express proposed engineering priority, not CVSS or confirmed exploit
severity. A01/A03/A05 describe observable implementation behavior; platform
risks and performance hypotheses require targeted validation.

## Existing safeguards

Typed translations, isolated Electron adapter, local-only current feature
set, explicit confirmation before vault-wide conversion, fresh vault.process
writes for closed notes, executable checks and existing 20 desktop scenarios.
Do not weaken these during refactoring. CI verifies builds, unit/integration
tests, history scanning and lockfiles, but does not run desktop tests.

The last 20/20 desktop pass was with the original E2E dependency tree.
PR #27 has zero reported npm findings and green CI, but must be tested in an
isolated VM before merge. No real user vault, clipboard or external files in
test fixtures.

## First implementation scope

A02: share single-line comment/inline-code masking for HTML and native
Obsidian comments; prevent comment-contained fences from changing outer
fence state. Preserve the existing conservative whole-comment-line policy for
text transformations, while allowing visible prose links in editor decorations.
Add regressions for both consumers. Remove the unused ViewUpdate import
(A12). This does not resolve multiline inline-code, nested fences, indented
code, all Markdown edge cases, or the remaining audit findings.

## Second Markdown implementation scope

A02: shared document-level block protection now covers indented code
(conservatively also deeply indented list continuation lines), common quoted
and list-prefixed fences, matching frontmatter delimiters including a BOM,
and inline backtick spans across paragraph lines. Both consumers share
offset-preserving masks. New tests cover protected and following visible
links; widget matching rejects escaped links and spans crossing masks.
An unmatched inline delimiter is conservatively protected through its
paragraph, with reset at blank lines/container changes. This is not a full
CommonMark/Obsidian parser: complex list indentation, lazy continuations,
HTML blocks, other extensions and exact renderer semantics remain review
items. Runtime desktop regressions remain pending. A02 is not closed.

Indented list/quote markers and common continuation fences are also covered.
The protection pass intentionally skips ambiguous deeply indented prose.

## A06 automatic editor origin

Automatic updates now obtain the source file from the documented CodeMirror
editorInfoField; paste uses the supplied MarkdownFileInfo and verifies the
editor identity. No active-file fallback is used. Deferred edits check the
captured path, file identity, editor identity, document and focus again.
Integration cases cover different source paths and stale/missing contexts.
A controlled split-pane paste scenario is added to the desktop suite.
Native popouts, external anchor event ownership and minimum-version desktop
compatibility are still unverified. A06 is not closed yet.

## Integrated review checkpoint — 13aff3c

CI 49171739696 and the isolated 25-case desktop suite passed. Both npm audits
reported zero known vulnerabilities; Gitleaks reported no leaks in scanned
history. One ESLint warning remains (declarative settings search API); retain
minimum-version compatibility until that migration is designed and tested.

| Finding | Current disposition |
| --- | --- |
| A01 | Fingerprinted plans, stale rejection, editor-aware writes; integration regressions pass. Native bulk apply/cancel still pending. |
| A02 | Shared conservative Markdown protection; complex renderer semantics remain open. |
| A03 | Exact automatic disjoint edits; native selection regression passes. |
| A04 | Hardened lexical paths, realpath/stat and executable handling; OS associations, network mounts and TOCTOU remain limitations. |
| A05 | Runtime settings normalization and persistence checks pass. |
| A06 | Origin binding and Reading View popout delegation pass targeted native scenarios; minimum-version coverage pending. |
| A07 | History replay and multi-selection guards pass; final same-line manual edit correction pending CI/desktop. |
| A08 | Picker rejection and supported round trips covered by integration checks; actual native picker still pending. |
| A09/A10 | Bounded optimization complete with measured evidence. Further performance work deferred. |
| A11 | Logical modules extracted; no arbitrary size caps. External editor/modal separation can be revisited with future feature work. |
| A12 | One nonblocking settings search warning remains; older API compatibility retained. |
| A13 | 126 unit cases plus integration and 25 native cases; actual OS clipboard/picker/shell, real bulk vault and OS/version matrix remain open. |

No release or merge authorization implied. Do not retain raw desktop logs,
user paths, or test environment identifiers in the repository. Confirm remaining
acceptance steps or explicitly defer them before merging.

A07 exact manual same-line edits passed CI 49172220222 and all 26 desktop
cases at 1055e56. Added three whole-vault desktop cases to address A01/A13;
acceptance remains pending. Performance scope stays complete.

Whole-vault apply/cancel/stale-note desktop cases passed at b49913b (CI
49172615045; 29/29 in 9.89 s). A01/A13 bulk native acceptance recorded.
Separate guarded native clipboard suite passed at 296d27a (CI
49173034595; 2/2 in 3.51 s). Real file/folder chooser, open/reveal and
minimum-version/other OS coverage remain pending. A manual native file
smoke checklist is documented in tests/e2e/README.md.

## Final Fedora review — 908b62d

All eight manual file picker/open/reveal checks passed as reported by the
maintainer, including executable-permission fixture reveal. Latest CI
49173355854 passed; 126 unit cases, both audits zero known findings,
Gitleaks no leaks (72 scanned commits), one ESLint warning. All planned
Fedora functional scenarios passed: 29 ordinary E2E, 2 native clipboard,
8 manual checks. See [acceptance record](INTEGRATION_TEST_PLAN.md).
A01/A03/A05/A06/A07/A08, bounded A09/A10 and modularization A11 are accepted
for the tested scope. A02/A04 retain documented parser and platform limits;
A12 retains the settings warning; A13 retains cross-platform/minimum-version
and independent dependency smoke coverage gaps. No additional speculative
optimization or refactoring required. Merge requires explicit approval.


## Live Preview external-link visibility regression (2026-12-14 UTC)

- User reported disappearing external links in Live Preview after the audit.
- Revision 7087f6b reproduced 23 failing states while Markdown remained
  intact. CI 49175350459 passed (CI does not run the desktop suite).
- Revision ab3d019 uses inclusive whole-link replacements and a highest
  precedence decoration provider. CI 49240723086 passed; the targeted
  desktop regression passed in 5.94 s. Reading View assertion now waits
  for asynchronous rendering. No claim of independent attribution to
  either change in isolation.
- Additional long-note scrolling/tab-switch coverage checks actual visible
  Linker widgets and unchanged source across 12 checkpoints in two notes.
  Extended desktop suite and manual visual verification remain pending.

- Revision 37ad503: CI 49241441328 passed; complete ordinary desktop
  suite passed on the isolated Fedora VM (7/7 suites, 31/31 cases in
  15.59 s), including the two visibility regression scenarios and all
  12 long-note/tab checkpoints. Runtime is unchanged from ab3d019.
  Manual visual acceptance of the original report remains pending.

- Manual visual acceptance (2026-12-14): user confirmed external links
  no longer disappear in the dedicated Fedora VM test vault. The fixture
  included 72 mixed Wiki/Markdown references to actual files and directories,
  spaces and Cyrillic paths, and a long note. Visual acceptance is complete;
  separate native opening of every fixture link was not reported. The runtime
  is unchanged from the fully tested ab3d019 revision.
