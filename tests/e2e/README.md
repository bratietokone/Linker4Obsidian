# Linker desktop E2E tests (Fedora)

These are **real Obsidian** smoke tests, not Obsidian API mocks.
They cover PR #14's core interactions: Linker activation, native YouTube
settings, Wiki-link conversion, automatic/manual YouTube behavior, and
external-link enable/disable UI.

## Requirements

- Fedora desktop session (Wayland or X11); use your **normal user**, not sudo.
- Installed desktop Obsidian binary that the
  [harness can launch](https://mnaoumov.dev/obsidian-integration-testing/guides/getting-started/).
  A standalone executable or native installation is recommended for the first run;
  Flatpak-only installations may need a separate launcher/binary configuration.
- Node.js 22+ and npm. Check with node --version.
- Network access for the **first** npm install of the separate E2E tooling.

From the root of your Linker checkout:

    npm ci --no-audit --no-fund
    npm run test:e2e

The E2E command builds the current checkout, stages main.js and manifest.json
in tests/e2e/dist/build/, installs E2E-only dev dependencies in
tests/e2e/node_modules/, and runs Vitest against a **temporary vault and
temporary Obsidian user profile**.

Your regular ~/.config/obsidian, current vaults, and installed plugins are not
the test targets. The library starts a separate CDP-controlled Obsidian
process, which may briefly focus a new window during startup.
Use OBSIDIAN_E2E_VISIBLE=1 npm run test:e2e to keep that test window visible.

CI checks only syntax and build staging of the harness (via
npm run test:e2e:check); it does not execute the desktop tests.
When an E2E assertion fails, the harness writes screenshots and state dumps to
tests/e2e/dist/integration-test-failures/.

The first run also checks that the installed Obsidian can be launched.
If it fails at the launcher stage, provide the full terminal log and output of
command -v obsidian; do not point the suite at your everyday Obsidian session.

## Scope / limitations

- These checks exercise the actual Obsidian renderer and editor APIs.
  They do not yet simulate OS-level keyboard shortcuts or the system clipboard.
- They do not open external files in a system application: those safety cases
  remain in tests/external-links.test.cjs and require a separate native test.
- Telegram Sync's vault.create/vault.modify case is tracked in issue #15.
  The E2E test is marked TODO until background processing is implemented.
- E2E is **opt-in and local**. GitHub Actions still runs the fast unit and
  mocked integration tests but does not open Obsidian on shared runners.
- This is a first version: the new E2E suite cannot be validated until it is
  executed on Fedora with a desktop Obsidian installation.

Run existing fast tests separately:

    npm test

The E2E dependency install is intentionally isolated from the root
package-lock.json and GitHub CI so it does not change publishing dependencies.
Dependencies in tests/e2e/package.json are pinned; the nested install uses
--no-package-lock. A tested lockfile can be committed after the first Fedora run.
