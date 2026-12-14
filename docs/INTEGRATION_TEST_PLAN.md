# Integrated code-audit acceptance

Integration of independently CI-tested PRs #27–32. Do not merge this branch
into main or publish a release before the maintainer's explicit approval
and isolated desktop acceptance. All original PRs remain open.

| PR | Scope |
| --- | --- |
| #27 | E2E dependency remediation |
| #28 | Shared Markdown protection |
| #29 | Runtime settings validation |
| #30 | External path handling and platform boundary |
| #31 | Confirmed conversion plans |
| #32 | Disjoint automatic editor changes |

Conflicts resolved in main.ts, externalLinks.ts and the three existing
test files, retaining the behavior and test additions from both sides.
Other changed files are copied verbatim from their reviewed PR heads.
The root package script adds the conversion suite; the E2E manifest and
lockfile are exactly those of #27. No version bump.

## CI before desktop acceptance

Run the standard CI workflow on the combined tree. Expect at least 123 unit tests
(122 integrated cases + isolated domain-bundle check), integration including
settings and real CodeMirror state, external-path/Markdown regressions,
conversion race/cancellation tests, security hooks, both npm audits,
lockfile checks and reproducible build. CI does not launch Obsidian.

## Dedicated desktop VM

Use a fresh disposable test user/profile/vault, no shared clipboard,
shared folders, personal data or account credentials. Node 22 supported
by the dependency tree (>=22.13); install Obsidian and graphical session.
Check the E2E README for harness preparation and exact smoke command.

1. Clean root npm ci, build, typecheck, lint, test and validate.
2. npm run test:e2e:setup; npm run test:e2e:check; audit both lockfiles.
3. Run the Cheerio smoke check documented in tests/e2e/README.md.
4. OBSIDIAN_E2E_VISIBLE=1 npm run test:e2e; record all current cases or investigate.
5. Exercise actual clipboard only with synthetic contents and isolation;
   test native file picker/open/reveal using benign fixture files.
6. Verify Markdown protected cases, normal conversions, multiple selections,
   Undo/Redo, changed preview, cancellation and open/closed vault notes.
7. Confirm settings migration/reload, external format switch and locales.
8. Preserve logs free of personal data. Add reproducible regression tests
   for failures before approval.

Windows/macOS native behavior, complex Markdown renderer semantics,
multi-window/editor identity and measured performance remain separate
review items. Passing Linux desktop tests is not cross-platform certification.

## First isolated VM acceptance result (2026-12-13)

- Tested revision: aa554cdabab51c3df7f9da989595e998bf3232a4;
  clean Git working tree reported after the run. Integration CI run
  49161963538 succeeded for that revision.
- Fedora 45 Workstation x86_64, GNOME/Wayland, VirtualBox, 4 vCPU,
  4 GiB configured RAM, 3D acceleration disabled; Node 22.23.4, npm 10.9.9.
- Obsidian AppImage, visible CDP-owned process with temporary profile and vault.
- Existing E2E suite: 5/5 files, 20/20 tests, 8.65 s. The owned process
  exited during teardown. GPU/VAAPI warnings did not prevent the pass.
- Both root and nested lockfile audits reported zero known vulnerabilities.
- Updated E2E dependencies were present and supported the existing suite.

This confirms the existing desktop suite on this specific integrated tree,
not full acceptance of new behavior or all overrides. The separate Cheerio
selector smoke result and full local setup/check output have not been
reported in the acceptance record. Native clipboard, picker and shell
opening, new bulk/stale-plan and selection/undo scenarios, popouts and
other operating systems remain to be tested. No personal paths, usernames,
CDP identifiers or raw desktop logs are retained here.

## Originating-editor checkpoint (2026-12-13)

- Revision 87076c128d983f855134d24cb2caacbb394301fe, CI 49168653969 passed.
- SSH-launched isolated Fedora VM: 5/5 suites, 21/21 E2E tests, 15.15 s.
  This includes the new controlled split-pane paste scenario. No system
  clipboard access or actual native shell launch was tested.
- Popout Reading View checkpoint: a2008b2005d8d22842563af2fd31f7c31ef9bead,
  CI 49169797233 passed. SSH-launched isolated desktop: 5/5 suites, 22/22
  tests in 7.90 s. The separate-window controlled click was intercepted
  before native shell fallback. This does not verify actual native opening.

## History and selection checkpoint (2026-12-13 UTC)

- Revision 9afc448b0e3170ff7ad6bb482d6ddd2ab3b501fe, CI 49170162665 passed.
- SSH-launched isolated desktop: 5/5 suites, 25/25 tests in 8.37 s.
- Manual YouTube undo/redo, disjoint selection preservation and controlled
  multi-selection paste delegation passed. Actual OS clipboard remains
  out of scope for these scenarios.

## External cursor cache checkpoint (2026-12-13 UTC)

- Revision c6e934263c331781cb5cfa39b4b1589b21a96936, CI 49170842113 passed.
- Isolated Fedora desktop: 5/5 suites, 25/25 tests in 8.21 s.
- Synthetic benchmark confirmed cursor-only speedup; see PERFORMANCE.md.

## Neutral prose edit checkpoint (2026-12-13 UTC)

- Revision 8043b70804e165f0e8fa2ca568d1c9b54b746bcf, CI 49171278317 passed.
- Isolated Fedora desktop: 5/5 suites, 25/25 tests in 9.96 s.
- Synthetic benchmark confirms neutral-edit remapping speedup; see PERFORMANCE.md.

## Bounded performance completion (2026-12-13 UTC)

- Revision 13aff3ce7a72e198fbad36f62d1d1039093e6b3c, CI 49171739696 passed.
- 126 unit cases, all integration checks, zero reported npm vulnerabilities
  in both audits; Gitleaks history scan found no leaks (68 commits scanned).
- Isolated Fedora desktop: 5/5 suites, 25/25 tests in 9.00 s.
- Final benchmark recorded in PERFORMANCE.md. No further speculative optimization.
- One settings API lint warning remains, plus dependency/tooling deprecation
  warnings. CI success is not a full security or platform certification.

Final A07 correction uses exact validated edits in open notes for both manual
commands, with same-line disjoint regression and one additional desktop case.
CI 49172220222 and 26/26 desktop cases passed at 1055e56 in 8.39 s.

## Whole-vault desktop acceptance (2026-12-13 UTC)

Three additional real Obsidian cases exercise the confirmation UI, open
editor and closed file writes, cancel without writes, fenced code protection,
and stale closed-note rejection after preview. A unique fixture extension
and exact preview counts guard against modifying unrelated fixture notes.
No runtime code or dependency changes. CI 49172615045 passed at b49913b;
6/6 suites, 29/29 desktop tests in 9.89 s.
Native clipboard/picker/shell and OS/version coverage remain separate.

## Native clipboard acceptance (2026-12-13 UTC)

Dedicated opt-in Linux Wayland VM config, excluded from ordinary E2E.
Operator must confirm no shared clipboard or private data. The suite
writes only its fixture, verifies it, guards the trusted paste event and
clears the disposable clipboard. CI 49173034595 passed at 296d27a;
1/1 native suite, 2/2 cases in 3.51 s. No production code or dependency
changes. Total accepted ordinary and native scenarios: 31 (separate runs).

## Final Fedora acceptance (2026-12-13 UTC)

The maintainer reported all eight manual smoke checks successful, without
remarks, using the disposable Fedora VM vault and external fixture files
prepared from 908b62d. The exact Obsidian application version was not
reported.

| Manual check | Result |
| --- | --- |
| Native file picker, Wiki link insertion | Pass |
| Wiki link opening in Live Preview | Pass |
| Native file picker, Markdown link insertion | Pass |
| Markdown link opening in Reading View | Pass |
| Folder picker and folder opening | Pass |
| Native picker cancellation | Pass |
| Reveal file instead of opening | Pass |
| Reveal-only fixture with executable permission | Pass |

CI 49173355854 at 908b62d passed: 126 unit cases, integration checks,
both npm audits zero known vulnerabilities, Gitleaks no leaks in 72
scanned commits, ESLint zero errors and one settings API warning.
29 ordinary E2E cases passed at b49913b and 2 native clipboard cases
at 296d27a. Subsequent commits changed test configuration/documentation
only, not the tested runtime.

The planned Fedora functional acceptance is complete (31 automated
desktop cases in separate runs, 8 manual checks). Remaining limitations:
Windows/macOS, minimum Obsidian version, complex Markdown renderer
semantics, filesystem races and OS associations. Independent Cheerio
selector smoke and complete local setup transcript were not reported;
CI lock checks and repeated desktop runs passed. Keep these limitations
visible; acceptance is not a security certification. No release, version
bump or merge authorization implied.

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

## New-note processing and current-note ribbon (Issue #15)

- Opt-in processing of newly created Markdown files after layout ready; no historical scan, no previous-content cache. Only pending new files respond to modify events during a 750 ms quiet window, bounded by 5 seconds. Existing-note changes require explicit conversion.
- Serial processing uses `vault.process`, skips open notes and active manual conversion, rechecks identity/settings at write time, and avoids no-op writes. Rename/delete/disable/unload discard pending work. Late appends and skipped files can be processed with the ribbon.
- Ribbon enabled by default; uses shared confirmation and stale-plan checks; reading view uses atomic disk processing only when uniquely open. Automatic YouTube processing respects both existing automatic switches. No Telegram Sync dependency.
- Runtime acceptance revision c0d168867dc18c88018a0267189e483e7c90f23c:
  CI run 49255647282 passed. Isolated Fedora desktop E2E: 8/8 suites,
  35/35 cases in 18.83 s, including new-note creation, immediate importer
  writes, unchanged older notes, ribbon confirmation in source and reading
  modes, and plugin reload with disabled ribbon. Earlier desktop failures
  exposed ribbon visibility issues; the fix avoids registering a disabled
  item at startup and reconciles the layout-ready state.
- Maintainer confirmed all four manual ribbon checks: disabled at full
  application startup, immediate enabling, enabled after full application
  restart, and immediate disabling.
- Telegram Sync's upstream `appendContentToNote` in
  `src/utils/fsUtils.ts` was inspected: it reads existing content and uses
  `vault.create` or `vault.modify`. A separate synthetic test folder in the
  disposable vault reproduced these API operations with two PNG attachments.
  The maintainer confirmed three passing checks: automatic embedding in
  a newly created note, no automatic embedding in a later update to an
  existing note, and no embedding when new-note processing is disabled.
  The ribbon also converted the remaining link after displaying confirmation.
- This validates the Obsidian API integration pattern, not a live Telegram
  Sync session or compatibility with every upstream version. Telegram Sync
  was not installed/configured for this test; no credentials or real
  messages were used. The existing editor-based automatic conversion is
  independent of the new-note toggle.
- Fedora functional acceptance for this feature is complete. Actual
  Telegram Sync integration, other platforms and minimum Obsidian version
  remain unverified. No version bump, release or merge authorization implied.
