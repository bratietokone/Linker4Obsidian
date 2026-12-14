# Linker 0.6.0 release candidate

Prepared 2026-12-14 from tested main commit 3df7f1e. This is a preparation record, not publication.

## Obsidian Community review follow-up ([#9](https://github.com/bratietokone/Linker4Obsidian/issues/9))

- Previous source-review crash, setting headings and reproducible-build blockers were resolved in 0.5.1. The candidate retains lockfile builds and official source linting.
- Unsafe assignments/calls/member access/returns are absent from baseline lint. Electron runtime require calls are isolated in a typed adapter with manual-input fallback; native platform coverage remains incomplete.
- Local paths are checked lexically and against canonical filesystem metadata; known executables are revealed. Remote URI hosts and special files are rejected. File associations, mounted remote filesystems, races and malicious file contents remain limitations.
- The external-link widget uses Obsidian createSpan; extension placeholders no longer produce sentence-case warnings.
- The old settings display API is retained to avoid raising the declared minimum 1.8.7; settings search on 1.13+ is a known limitation.
- Direct filesystem access and explicit vault enumeration are necessary capabilities explained in the README and external-links documentation.
- Baseline [CI 49311999358](https://github.com/bratietokone/Linker4Obsidian/actions/runs/49311999358) reported zero known root and isolated E2E dependency vulnerabilities, no leaks, reproducible output and 0 lint errors / 14 warnings. Those results are not a candidate scan.

## Advisory warnings

The candidate removes two redundant regex escapes and adds a reason to the existing narrowly scoped inert-template lint directive. Remaining warnings are intentionally not suppressed: window timers (services and importer lifecycle), declarative settings (compatibility), control characters (intentional URL/label validation), template creation and HTML parsing. The parser never attaches received nodes to the active document; it returns normalized text only. Native requestUrl limits are documented in [WEB_LINK_TITLES.md](WEB_LINK_TITLES.md) and the README. A fresh lint and Community preview are required; local ESLint cannot substitute for the directory scanner.

## Community preview 2026-12-14 (a75ea00): Failed

The actual directory scanner flagged two blocking rules that baseline local CI did not catch:

- `obsidianmd/no-static-styles-assignment` at src/main.ts:98. Replace the direct style override with a scoped class and ship styles.css through CI, isolated E2E staging and the attested release.
- `obsidianmd/no-unsupported-api` on 33 lines in src/settings/tab.ts. All reported lines access the application's own `this.plugin.settings` property, not new settings UI methods. The settings host is now a separate explicit interface with a getLinkerSettings callback, not a Plugin intersection or a member called plugin. The same settings data and old display API remain; do not raise minAppVersion simply to satisfy an apparent symbol-resolution false positive. A new Community preview is needed to verify the diagnosis.

Both rules are now errors in local ESLint as well. The scanner also flagged Node built-ins and Electron adapter calls as unsafe; these warnings are not reproduced by the installed typed local checker, so their cause is not yet confirmed. Keep the existing runtime validation and do not suppress scanner findings. Other warnings include timers, the legacy settings API, control-character regexes and inert template parsing. Dependencies passed in the directory preview.

CI 49318999910 and Fedora E2E (45/45, 10 files, 22.61s) passed for a75ea00 before these changes. The updated candidate needs fresh CI, desktop checks and directory preview.

## Release gates

- [ ] Candidate CI successful; check actual lint, dependency-audit and reproducible-build results.
- [ ] Re-run isolated Fedora E2E on the candidate and check the version/upgrade and title workflows. Baseline PR #36 reported 45/45 desktop tests; no new candidate desktop run yet.
- [ ] Run Obsidian Community Review branch for the candidate commit; review all sections including network behavior and HTML handling.
- [ ] Maintainer explicitly approves merge and automatic publication.
- [ ] Verify the 0.6.0 tag, GitHub assets and attestations, then verify the Community release review.

No change to the minimum app version, dependency versions, runtime network policy, plugin ID, attachment audit scope. The release workflow now includes styles.css as a required attested asset. Windows/macOS and minimum-version native testing remain unverified. Keep #9 open for remaining compatibility work.
