# Linker desktop E2E tests (Fedora)

These are **real Obsidian** smoke tests, not Obsidian API mocks.
They cover Linker activation, native settings, Wiki-link conversion,
automatic/manual YouTube behavior, external-link dialogs and Reading View,
trusted keyboard input, plugin lifecycle, and controlled paste-event fixtures.

## Requirements

- Fedora desktop session (Wayland or X11); use your **normal user**, not sudo.
- Installed desktop Obsidian binary that the
  [harness can launch](https://mnaoumov.dev/obsidian-integration-testing/guides/getting-started/).
  A standalone executable or native installation is recommended for the first run;
  Flatpak-only installations may need a separate launcher/binary configuration.
- Node.js 22.12+ in the Node 22 series (the CI runtime) and npm. Check with node --version.
- Network access for the **first** npm install of the separate E2E tooling.

From the root of your Linker checkout:

    npm ci --no-audit --no-fund
    npm run test:e2e:setup    # once, and after E2E dependency updates
    npm run test:e2e

The setup command runs npm ci against tests/e2e/package-lock.json, replacing
only tests/e2e/node_modules/ with the locked E2E dependency tree.
The normal E2E command builds the current checkout, stages main.js and
manifest.json in tests/e2e/dist/build/, checks that the dependencies are
already present at their required versions **without contacting npm**, and
runs Vitest against a **temporary vault and temporary Obsidian user profile**.

Your regular ~/.config/obsidian, current vaults, and installed plugins are not
the test targets. The library starts a separate CDP-controlled Obsidian
process, which may briefly focus a new window during startup.
Use OBSIDIAN_E2E_VISIBLE=1 npm run test:e2e to keep that test window visible.

CI checks lockfile consistency, performs an npm ci dry-run with lifecycle
scripts disabled, and checks syntax and build staging of the harness (via
npm run test:e2e:check); it does not execute the desktop tests.
When an E2E assertion fails, the harness writes screenshots and state dumps to
tests/e2e/dist/integration-test-failures/.

The first run also checks that the installed Obsidian can be launched.
If it fails at the launcher stage, provide the full terminal log and output of
command -v obsidian; do not point the suite at your everyday Obsidian session.

## Scope / limitations

- These checks exercise the actual Obsidian renderer and editor APIs,
  including trusted keyboard text entry and **controlled Obsidian workspace
  paste events** with explicit `DataTransfer` fixture text. They do **not**
  issue an OS-level paste shortcut and do **not** read the system clipboard.
  The event fixture is not equivalent to a real Ctrl+V operation.
- **Security note (2026-12-13):** A previous experimental test used trusted
  `Mod+V` with `useInMemoryClipboard`. On Fedora, native paste bypassed
  the test's clipboard API substitution and pasted the *actual* user clipboard.
  That unsafe shortcut test was removed. Never run OS-level paste shortcuts
  on the normal desktop just because a renderer/Electron clipboard mock exists.
  To test genuine Ctrl+V later, isolate the clipboard at the compositor/display
  session boundary and verify that isolation separately.
- They do not open external files in a system application: those safety cases
  remain in tests/external-links.test.cjs and require a separate native test.
- Telegram Sync integration is out of scope here; issue #15 will be discussed
  separately before its implementation and dedicated integration tests.
- E2E is **opt-in and local**. GitHub Actions still runs the fast unit and
  mocked integration tests but does not open Obsidian on shared runners.
- On 2026-12-13, all 20 scenarios passed on Fedora with a visible Obsidian
  AppImage after a clean installation from the nested lockfile. The earlier
  18-scenario suite also passed in hidden and visible runs.

Run existing fast tests separately:

    npm test

The E2E dependency tree is intentionally isolated from the root
package-lock.json so it does not change publishing dependencies.
The nested lockfile pins the resolved dependency tree and tarball integrity
hashes, including optional platform packages. Running npm run test:e2e does
not update or reinstall dependencies; rerun setup after lockfile changes.
For dependency updates, regenerate the nested lockfile from its manifest in
a clean directory without node_modules, review the diff, run the lockfile
check and repeat setup and the desktop tests. Do not copy a lockfile from
an existing node_modules tree that omits integrity or platform packages.
Use npm 10.9.9 (the version used to validate this lockfile). If a clean
package-lock-only install produces a tree that npm ci rejects, repeat
npm install --package-lock-only --ignore-scripts --include=dev --include=optional
in the same temporary directory, retaining the generated lockfile. Verify with
npm ci --dry-run --ignore-scripts --include=dev --include=optional before
copying the lockfile back. Do not bypass peer dependency resolution.

To audit the E2E lockfile separately (requires network):

    npm --prefix tests/e2e audit --package-lock-only

## E2E dependency security

The 2026-12-13 audit of the nested lockfile reported 21 affected dependency
entries (12 high, 9 moderate), including transitive basic-ftp, extract-zip,
deepmerge-ts, css-what, glob and minimatch. This is a dated snapshot, not an
allowlist. The suggested forced remediation downgraded
obsidian-integration-testing from 19.0.0 to 1.2.1; do not apply it blindly.
No compatible complete remediation was established by that audit.

In particular, extract-zip has archive extraction path traversal advisories
(GHSA-jmr9-qjv8-65gv and GHSA-7pqw-9j4j-h8q3). A separate Obsidian profile
and vault do not sandbox the test runner or its dependencies. Prefer a
disposable dedicated test VM without personal vaults, credentials, shared
home directories or clipboard integration for future desktop runs. Use only
trusted Obsidian binaries and synthetic fixtures; avoid untrusted archives,
remote inputs and proxy configuration. Run without elevated privileges.
If VM isolation is unavailable, defer optional desktop tests rather than
assuming a temporary profile protects the host.

CI audits the nested lockfile separately without installing or running the
E2E harness. Both audit reports are retained in the existing dependency-audit
artifact. Findings are advisory and visible; a successful CI is not evidence
of zero vulnerabilities. Reassess upstream updates and compatible dependency
changes, validate the lockfile, and rerun the desktop tests in isolation.

## Controlled paste E2E scenarios

The `clipboard.e2e.test.mjs` file exercises the plugin's registered
`editor-paste` handler with explicitly supplied `DataTransfer` data.
When automatic YouTube embedding is enabled, the handler prevents default
paste and inserts the embed. When it is disabled, the handler leaves the
event and document unchanged; a synthetic event does not trigger browser
default insertion.

These tests do not read or write the OS clipboard. Run just these cases with:

    npm run build
    node scripts/prepare-e2e.cjs
    OBSIDIAN_E2E_VISIBLE=1 npm --prefix tests/e2e test -- -t "controlled paste"

Do not add `pressKey({ key: 'v', modifiers: ['Mod'] })` or similar native
paste shortcuts unless an independently isolated clipboard display session
has been set up and verified.
