# Development roadmap

Baseline 0.5.1; maintainer approved proceeding with incremental audit and
refactoring on 2026-12-13. See [code audit](CODE_AUDIT.md). This is a working
sequence, not a release schedule. No new release or version bump without
separate maintainer approval.

## Technical work

- [x] Record findings and acceptance criteria; regression tests first (PR #28; pending merge).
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
- [ ] Independent Cheerio selector smoke and complete local setup record.
- [x] Validate refactoring in real Obsidian on Fedora and repeat audit.
- [ ] Expand OS/version coverage before claiming cross-platform compatibility.

## Functional work (separate design and approval)

1. Initial new-note processing ([#15](https://github.com/bratietokone/Linker4Obsidian/issues/15)): implemented for 0.6.0 with opt-in bounded importer processing; later updates to existing notes remain manual.
2. Auto Link Title: implemented for 0.6.0 with opt-in automatic network requests and explicit manual actions; see [design and limits](WEB_LINK_TITLES.md).
3. Read-only attachment audit, exclusions, preview and report.
4. Optional, confirmed trash operation only after audit accuracy is validated.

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
