# Permanent Linker test workspace (dedicated Fedora VM)

Use a synthetic vault, not your personal Obsidian vault. Automated desktop
E2E and manual checks share the same permanent vault path.

## First run and updates

Close the permanent test vault before installing or resetting. From a clean
checkout of the branch to test, with Node.js 22 and a graphical session:

    npm ci --no-audit --no-fund
    npm run test:e2e:setup
    OBSIDIAN_E2E_VISIBLE=1 npm run test:workspace:run

This runs validation, type checking, lint, build, fast tests, E2E structural
checks, and **all 15 desktop suites (64 cases at the time of writing)** in
one Obsidian instance against **~/Linker-Test/Linker-Test**. The workspace
runner uses a custom Vitest global setup; it does not create another vault.
With OBSIDIAN_E2E_VISIBLE=1, the entire desktop run is visible.

The existing vault stays in place. A fresh Obsidian user profile and a
uniquely named configuration directory within this vault isolate automated
plugin settings from manual settings. A generated note directory within the
same vault contains all E2E-created notes. The startup smoke checks copied
settings, explicit cleaning, undo/redo and reload, then resets the test
configuration to defaults before the desktop regression cases attach to the
same instance. Every suite verifies the actual live vault/configuration.
Whole-vault conversions check the exact preview scope before applying.

Close the normal Linker test vault first to avoid concurrent writes. The
runner creates a private recovery copy in Reports while E2E runs. After
the owned instance closes, it deletes only its generated directories,
checks that preexisting notes and normal .obsidian files are byte-for-byte
unchanged, and discards the recovery copy on success. If preservation fails
or the run is abruptly interrupted, the copy remains; inspect the report
and copy before manually recovering. A new run refuses leftover session
directories rather than deleting them automatically.

If all tests and preservation checks pass, the runner installs the compiled
main.js, manifest.json and styles.css from that exact commit into the
permanent test vault. The manifest's release version may still be
0.6.0; use the build record and SHA-256 to identify a development build.
No personal vault or previous temporary vault is a test target. Logs record the
commit, commands, results and installed bundle hash in Reports; a failure
stops installation and is recorded there. The E2E harness retains any
failure screenshots/state dumps in tests/e2e/dist/integration-test-failures/.

For an explicitly manual-only build, without rerunning the whole suite:

    npm run test:workspace:prepare

This builds and installs from a clean checkout. E2E is not claimed to pass.
The setup refuses an existing unmarked Linker-Test directory and does not
adopt or delete it. Do not copy the marker into an existing vault. If there
is a conflict, inspect the existing directory and relocate it deliberately
before creating a new workspace.

Open exactly ~/Linker-Test/Linker-Test via **Open folder as vault** in Obsidian.
If the previous ~/Linker-Test/Vault directory exists, inspect and archive it outside the workspace before removing it. Setup never deletes it.
Trust only this synthetic vault. On the first run, enable Community plugins
if prompted; check that Linker is enabled. Reopen the vault after every
build installation (the development bundle has the same version as the
released plugin until the release version bump). Start in Examples/00 Start.

For current-note cleaning, open the cleaner example in source mode. Enable
Link Cleaner (paste cleaning may remain off) and run **Preview and clean links
in current note**. Check full before/after destinations and removed parameters;
deselect a link, cancel, then reopen and apply a selected subset. Verify only
selected destinations change, labels and protected links remain intact, and
Undo/Redo restores the entire batch in one step. With the master off the
command must be unavailable. No title requests or YouTube embedding should
be triggered by applying the preview.

For whole-vault cleaning, run **Preview and clean links in entire vault**
in this synthetic vault only. Verify nothing is selected initially; search by
path, review individual URLs, check that only removed fields are struck
through, and select a subset across notes. Confirm selection or return to
the list via the back arrow without modifying files; Cancel discards that note's
draft. Check that the basename and folder are separate, selection checkboxes
are first, comparison blocks have equal widths, and Cancel is rightmost.
Verify the cleaned URL uses the theme success color and the original URL
retains its deletion marks in both light and dark themes. Clicking a line
label must toggle only that link. Select-all and deselect-all buttons must
disable at full and empty selection respectively, including when a search
hides some notes. Verify the compact note details wrap at a narrow width,
a partially selected note is marked as mixed, and search and scroll
position are preserved. The global confirmation must show selected
note/link counts and the backup/Undo warning. Returning from confirmation
or closing it must not write any files. Check that the header and footer
stay visible while only the list scrolls, including in a smaller window.
Reopen, confirm and apply selected changes to a closed note and an open source note;
verify skipped/protected links, the per-note result, and unchanged unselected
notes. Undo in the open editor restores that note only (there is no global
Undo for closed notes). Run again and change a selected note after preview;
it must be skipped and reported. Stop applies between notes; already saved
changes remain.

## Layout

    ~/Linker-Test/
      .linker-test-workspace
      Linker-Test/                 # the permanent Obsidian vault
        .obsidian/plugins/linker/
        Examples/            # generated notes and attachments
      External/              # harmless fixtures outside the vault
      Fixtures/<digest>/     # reference copies of generated inputs
      Reports/               # run logs, build records, reset backups

The authoritative fixture definitions and synthetic media assets live
in tests/fixtures/ in the repository. The setup adds missing examples
without overwriting edited examples, other notes, community-plugin choices
or Linker's existing data.json. The reference copies are not used as mutable
test inputs. The regression tests use their own generated test cases inside the permanent vault;
the cleaner settings/paste suite also imports the same cleaner note from
the shared fixture module.

After editing/performing bulk conversion, to restore the predefined examples:

    npm run test:workspace:reset

The previous Examples and External directory trees are moved into a new
Reports/reset-* backup before regeneration. Notes elsewhere in the vault
and all .obsidian settings are kept. Keep the vault closed during reset.
This command never deletes another vault. If the operation is interrupted,
inspect the backup, then rerun the setup to generate missing fixture files.

## Manual acceptance checklist

Record the Obsidian version, build revision and observed behavior in Reports.
Use source mode and Reading View where relevant. Check changes before and
after each preview; a cancellation must not rewrite the note.

| Example | What to verify |
| --- | --- |
| 01 Attachments | Existing Wiki-links, named aliases and headings, PNG/WebP/SVG images, real PDF/audio/video, unknown extension, missing target and existing embed. With default rules, images/PDF/audio/video become embeds, Markdown notes and unknown extensions remain links. Change the rules, run preview, cancel, then apply. Confirm no duplicate embed marker and protected code unchanged. |
| 02 Web titles | Automatic title handling is opt-in. Test enabled/disabled, manual fetch/refresh and current-note preview with consent; retain the manually titled link unless explicitly refreshing; invalid domain stays unchanged. Title requests are real network requests when enabled. Test YouTube master and automatic switches separately. |
| 03 External links | Open Markdown and Wiki links, Unicode filename and folder. Try Insert link to external file/folder via native picker, cancel it, and verify both formats and the reveal mode. The missing file should show a notice. Reveal-only.txt contains plain text and has its executable bit set; it must only be revealed, never launched. |
| 04 Link Cleaner | Open the Link Cleaner settings page. Master off by default, both built-ins enabled, exclusions/custom rule add/edit/cancel/delete, invalid input rejected, off/on and restart retain preferences. Try all four UI languages. Verify that opening notes never cleans links and pasting leaves links unchanged by default. Enable cleaning, place the cursor on a tracked URL or Markdown link, run Clean web link via Ctrl+P or the editor context menu; verify only the destination changes, and undo restores it. Signed/excluded URLs and protected text must stay unchanged. Enable Clean links on paste, paste plain, labeled and multiple tracked links; labels and existing URLs remain unchanged, and one undo removes the paste. Signed/excluded links, code and typing remain untouched. Disable the master switch and verify manual actions and paste cleaning are inactive. Re-enable it and check the paste preference is retained. |
| 05 Protected text | Check frontmatter, code fences, inline code and comments against the conversion scope; only supported contexts may be changed. |
| 06 Imported note template | Use a text editor to save the fenced body as a new Markdown file in the test vault while Obsidian is open. Compare Process new notes off and on with identical input, and verify that an existing note is not processed merely because the option changed. |
| Entire vault | Run preview on the synthetic vault only, cancel and confirm no writes, then apply the selected changes. Restore examples with reset if needed. |
| Persistence | Change settings, close/reopen the vault, confirm the settings remain, then run another build installation and verify persistence again. |

For the Link Cleaner rule editor, check that a new empty rule has a disabled
Apply button but no red errors. Enter `123` in Domains and Remove parameters:
only Domains is invalid. Try multiple incorrect comma-separated entries
(`https://example.com, example.com/page, *.example.com`) and verify that each
has a specific explanation. Try `*, ref=123, *utm` in Remove parameters and an
invalid value in Keep parameters; only those fields should show red errors.
Correct the inputs and verify that the errors disappear immediately. Clearing
both parameter fields after editing should disable Apply and explain why.
A keep-only rule is valid. Global and potentially functional parameter
warnings must remain advisory, with Apply enabled for valid rules.
Check the same domain diagnostics and Apply behavior in Excluded domains.
Verify the layout in light and dark themes and at a narrow settings width.

Real clipboard shortcuts and the desktop shell/picker are not part of
ordinary E2E. Native clipboard tests remain separate and opt-in: only after
confirming Wayland VM isolation, shared clipboard disabled, no shared
folders/personal credentials, and wl-clipboard installed, use the existing
command documented in [desktop E2E](../e2e/README.md). Never automate actual
OS paste against an everyday user session. The picker and native shell
checks stay manual, using only the External fixture directory.
