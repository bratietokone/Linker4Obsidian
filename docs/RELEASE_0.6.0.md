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

The candidate removes two redundant regex escapes and adds a reason to the existing narrowly scoped inert-template lint directive. Remaining warnings are intentionally not suppressed: window timers (services and importer lifecycle), ribbon visibility (host-specific inline override validated locally), declarative settings (compatibility), control characters (intentional URL/label validation), template creation and HTML parsing. The parser never attaches received nodes to the active document; it returns normalized text only. Native requestUrl limits are documented in [WEB_LINK_TITLES.md](WEB_LINK_TITLES.md) and the README. A fresh lint and Community preview are required; local ESLint cannot substitute for the directory scanner.

## Release gates

- [ ] Candidate CI successful; check actual lint, dependency-audit and reproducible-build results.
- [ ] Re-run isolated Fedora E2E on the candidate and check the version/upgrade and title workflows. Baseline PR #36 reported 45/45 desktop tests; no new candidate desktop run yet.
- [ ] Run Obsidian Community Review branch for the candidate commit; review all sections including network behavior and HTML handling.
- [ ] Maintainer explicitly approves merge and automatic publication.
- [ ] Verify the 0.6.0 tag, GitHub assets and attestations, then verify the Community release review.

No change to the minimum app version, dependency versions, runtime network policy, plugin ID, release workflow or attachment audit scope. Windows/macOS and minimum-version native testing remain unverified. Keep #9 open for remaining compatibility work.
