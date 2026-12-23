# Linker desktop E2E tests (Fedora)

These are **real Obsidian** smoke tests, not Obsidian API mocks.
They cover Linker activation, native settings, Wiki-link conversion,
automatic/manual YouTube behavior, external-link dialogs and Reading View,
trusted keyboard input, plugin lifecycle, controlled paste-event fixtures,
Link Cleaner settings, opt-in paste cleanup (history, title/YouTube ordering), selectable current-note cleanup (cancel, stale rules/content, pagination, undo/redo), whole-vault cleanup (managed selection, stale notes/rules, stop, open and closed notes), and explicit single-link cleanup (command/menu, undo/redo,
exclusions, stale targets and automation independence).

## Permanent VM test workspace

For the routine VM workflow use [the permanent test workspace](../manual-vault/README.md):
`OBSIDIAN_E2E_VISIBLE=1 npm run test:workspace:run` runs every ordinary desktop
suite in one instance at `~/Linker-Test/Linker-Test`. The workspace-specific
global setup publishes that actual vault and CDP endpoint to all workers;
test fixtures and test settings are isolated inside the vault. Each suite
checks the live target and original files are checked after teardown.

The standalone `npm run test:e2e` described below remains an opt-in disposable
mode when run outside the workspace runner. Native clipboard tests also
remain disposable and opt-in.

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
The standalone E2E command builds the current checkout, stages main.js, manifest.json and
styles.css in tests/e2e/dist/build/, checks that the dependencies are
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

The initial 2026-12-13 nested lockfile audit reported 21 affected dependency
entries (12 high, 9 moderate). The maintainer's experimental updated lockfile
reported zero known vulnerabilities and passed npm ci --dry-run. The updated
tree removes extract-zip and reduces registry packages from 355 to 290.
The earlier 20-test desktop pass predates these dependency changes.
A subsequent isolated Fedora 45 VM run at aa554cd on 2026-12-13 passed
all 20 existing desktop cases with the updated dependency tree (5 suites,
8.65 s); both lockfile audits reported zero findings. See
[the integration acceptance record](../../docs/INTEGRATION_TEST_PLAN.md).
The independent Cheerio smoke was not recorded at that historical checkpoint;
the separate smoke is now automated (see below).

Temporary npm overrides in the nested manifest:
- obsidian-integration-testing -> webdriverio 9.32.0: updates the WDIO family,
  deepmerge-ts and archiver without downgrading the harness.
- @wdio/utils -> @puppeteer/browsers 3.3.2: removes the older browser helper,
  extract-zip and the old proxy/FTP chain.
- puppeteer-core 26.1.0: retains the harness's original Puppeteer version and
  prevents npm selecting a second, vulnerable version for WDIO's optional peer.
- @wdio/config -> glob 14.0.8: fixes vulnerable glob and its dependency chain.
- readdir-glob -> minimatch ^11.0.13: resolves the remaining minimatch findings.
- chromium-bidi -> zod ^4.6.6: keeps the patched Zod release.
- css-what 8.1.0: resolves selector parser advisories in Cheerio's tree.
- parse5 8.1.1, parse5-htmlparser2-tree-adapter 8.0.2 and
  parse5-parser-stream 8.1.1: address GHSA-wp8c-jm64-5g84 without changing
  the test harness or WDIO version.

Several overrides cross upstream major-version or peer ranges (especially
Puppeteer, glob, minimatch, and the ESM-only css-what). A successful audit
does not establish runtime compatibility. Reassess overrides on every
harness upgrade, remove them when upstream ranges permit, and do not use
forced audit downgrades or bypass peer resolution.

Before accepting updated dependencies, install from the nested lockfile in a
dedicated test VM, run the lockfile audit and check, and run all desktop E2E
cases in the permanent workspace. The separate no-GUI dependency smoke runs
after setup and before both ordinary and native E2E. It checks Cheerio HTML,
XML, buffer and streamed input, selectors and serialization through ESM and
CommonJS, plus the WebDriverIO and Obsidian harness imports:

    npm --prefix tests/e2e run test:dependencies

### 2026-12-23 audit remediation checkpoint

The post-PR #44 main audit (9b23399, CI run 51310675301) identified one
moderate root-tree entry (semver, GHSA-rfgr-cjwv-66j6) and ten high-severity
E2E dependency entries. The root lock now uses semver 6.3.2 and 7.8.6;
a scoped override for node-exports-info ensures its compatible 6.x release.
Root audit: zero findings. parse5-family upgrades remove three E2E entries.
Seven high-severity E2E entries remain through the domutils advisory
family (GHSA-42h4-gpjh-8xhf, GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762,
GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp, GHSA-67qx-9g9r-35qr).
These are affected dependency-tree entries, not seven distinct plugin runtime
vulnerabilities. The test dependencies are not bundled in Linker.

Tested but rejected: forcing domutils 4.1.2 breaks the current CSS selector
adapter (missing isTag); forcing css-select 7.0.0 also breaks Cheerio's
selector import (missing _compileToken). Both had a green npm audit but
failed the real selector smoke on Node 22.23.4. Do not retain those overrides,
downgrade obsidian-integration-testing to 1.1.2, or mask the findings.
The compatible partial update passed the dependency smoke on Node 22.23.4
with npm 10.9.9. Real-Obsidian acceptance is still required. Track the
remaining upstream compatibility work under issue #9; use only the isolated
synthetic test vault meanwhile.

A separate Obsidian profile and vault are not a security sandbox. Prefer a
disposable dedicated test VM without personal vaults, credentials, shared
home directories or clipboard integration even when audits report zero.
Use trusted binaries and synthetic fixtures, without elevated privileges.
Never run OS-level paste shortcuts on an ordinary desktop.

CI audits the nested lockfile separately without installing or running the
E2E harness. Both audit reports are retained in the existing dependency-audit
artifact. Findings are advisory and visible; a successful CI is not evidence
of zero vulnerabilities or desktop compatibility.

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

## Dedicated VM native clipboard checks

The ordinary 29-case suite remains clipboard-independent. A separate
`test:e2e:native` command now checks real Ctrl+V with embedding on/off.
Only use a disposable Linux Wayland VM with **shared clipboard disabled**,
no personal vaults, no shared folders, and an unlocked graphical session.
Virtualization detection and environment flags do not verify isolation:
the operator must check the VM settings first. Do not use a normal desktop
or CI. This command replaces the VM clipboard with synthetic fixture data
and clears it afterwards; it does not preserve prior contents.

Install the Fedora package `wl-clipboard` in the test VM if missing.
With the graphical session environment available, run:

    LINKER_NATIVE_VM_TESTS=1 OBSIDIAN_E2E_VISIBLE=1 npm run test:e2e:native

The native config checks explicit opt-in, VM detection, Wayland environment,
visible mode and wl-clipboard tools. The suite writes and verifies the
fixture before issuing a trusted paste shortcut, rejects unexpected paste
payloads at the renderer capture phase, and asserts only fixture equality.
Ordinary tests still prohibit native paste shortcuts. CI checks the new
files' syntax only. CI 49173034595 and both native clipboard cases passed
at 296d27a on the isolated Fedora Wayland VM in 3.51 s. Actual OS file
picker and shell launch/reveal are checked separately with harmless
fixtures; no new desktop automation framework is required.

## Native file dialog and shell smoke checklist (dedicated VM only)

Close the harness-owned instance first. Create a new disposable vault and
separate external fixtures (not inside the vault). From the repository root:

```bash
set -e
npm run build
root=$(mktemp -d /tmp/linker-native-files.XXXXXXXX)
mkdir -p "$root/vault/.obsidian/plugins/linker" "$root/external/Test folder"
cp main.js manifest.json styles.css "$root/vault/.obsidian/plugins/linker/"
printf '[]\n' > "$root/vault/.obsidian/community-plugins.json"
printf '# Native file smoke test\n\n' > "$root/vault/Test.md"
printf 'Linker test fixture\n' > "$root/external/Sample file.txt"
printf 'Non-executable test content\n' > "$root/external/Reveal-only.txt"
chmod +x "$root/external/Reveal-only.txt"
printf 'Test vault: %s/vault\nExternal fixtures: %s/external\n' "$root" "$root"
```

Open only the printed temporary vault in Obsidian on the dedicated VM,
trust this synthetic vault, enable Linker in Community plugins, enable
external links, set language to English if desired, and open Test.md.
Select Live Preview/source mode for inserting links. Do not select real
user files. In the native file chooser navigate to the printed fixture
folder; manual absolute path entry is not a successful picker test.

1. Insert link to external file -> Browse -> select Sample file.txt.
   Verify path and default display name, insert the link in Wiki format.
2. Repeat in Markdown format. Both links should open the same harmless
   text file in the default application (if a handler is installed).
   Check one in Live Preview, one in Reading View.
3. Insert link to external folder -> Browse -> select Test folder.
   Open it with the default file manager.
4. Open either chooser again and cancel it. The Linker dialog should
   remain usable for manual path entry; cancel the Linker dialog too.
   Note content must not change. If no native chooser is available,
   record that limitation separately, not as a successful picker.
5. Set On click to Show in file manager and click the sample file link.
   The file manager should reveal the file. Set On click back to Open in
   default application / file manager; insert a link to Reveal-only.txt
   and verify it is revealed, not opened or executed. This file contains
   only harmless text, despite its executable permission bit.

Record each observation and any missing desktop handlers, plus the tested
Obsidian version. Close the temporary vault when finished; remove only the
specific generated temporary directory after verifying its path. No real
vaults or personal paths should be included in reports. This is a manual
smoke check, not OS-wide compatibility certification. All eight manual
checks passed as reported by the maintainer at 908b62d, with no remarks.
See the [acceptance record](../../docs/INTEGRATION_TEST_PLAN.md).


### Settings compatibility with real Obsidian versions

The permanent-vault runner accepts an optional exact app version:
`LINKER_OBSIDIAN_VERSION=1.8.7 OBSIDIAN_E2E_VISIBLE=1 npm run test:workspace:run`.
The harness downloads the matching app/shell when required, verifies the
actual runtime version before smoke commands, and uses the same managed
permanent vault with isolated settings. No version override means the installed
app. Run separately, never concurrently. Old releases may take longer on the
first download. The candidate must pass both the installed current version
and 1.8.7 before minimum-version compatibility is confirmed.
