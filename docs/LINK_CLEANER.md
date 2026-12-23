# Link Cleaner — agreed direction

Independent offline URL cleaning, before title lookup or YouTube formatting,
with existing YouTube precedence preserved. Built-in data ships with the
plugin; individual built-in rule IDs can be disabled. Domain-specific and
custom remove/keep rules are supported; exclusions and keep rules win.
No external rule downloads. Preserve exact retained URL bytes and fragments.
Skip suspected signed/authentication URLs and ambiguous syntax. Detection
is conservative, not a guarantee of recognizing every sensitive URL.

## Stage 1 — pure core
Initial small built-in list: utm_*, fbclid, gclid, msclkid, dclid; YouTube si.
Exact host or subdomain matching; parameter names matched case-insensitively
after decoding. No network, editor writes, settings persistence or UI.
Custom options are typed internal inputs, not yet persisted user settings.
Regression tests cover preservation, exclusions, overrides and idempotence.
Further review of signed URLs and ambiguous encodings required before wiring.

## Stage 2 — settings
Persisted master switch defaults to off. Disabling retains all rules.
Native settings section with per-rule toggles, exclusions and custom
remove/keep rule editor, localized EN/RU/ES/zh-CN. Invalid custom scopes
are rejected rather than widened. All entry points must honor the master switch.

## Stage 3 — manual cleaning
With the master switch on, the **Clean web link** command and editor context
menu operate on exactly one recognized HTTP(S) link containing the cursor
or selection. Plain URLs, angle autolinks and inline Markdown links are
supported; labels, titles, delimiters and retained URL bytes are preserved.
The same conservative Markdown scanner skips protected text and ambiguous
syntax. A new scan verifies that the replacement remains one complete
link. Only the URL destination is changed, by one editor transaction
(undoable). Check availability without side effects; recheck the note,
selection, source view, conversion state and current rule configuration
before applying a menu action. Report unchanged, excluded and protected
links without writing. No network calls or clipboard changes. Manual cleaning
does not trigger automatic Wiki/YouTube conversion.

## Opt-in cleaning on paste
A separate **Clean links on paste** preference defaults to off and requires
the master switch. Turning the master off retains the preference. Only
complete supported HTTP(S) tokens wholly contained in an explicit paste into
a Markdown editor are eligible, including labeled links and multiple
selections. Typing, opening notes, undo/redo and pre-existing links are not
cleaned. The exact destination edits are composed with the original
CodeMirror transaction; the cleanup is offline and undoable with the paste.
Existing rules, exclusions, signed-URL guards and Markdown protection apply.
If the edited tokens cannot be validated in document context, skip cleaning.
The title pipeline sees the already-cleaned URLs; the direct YouTube paste
handler uses the same planning logic before embedding. Other automation
keeps its own behavior and settings; title enrichment remains asynchronous.

## Current-note preview
**Preview and clean links in current note** is available in an unambiguous
Markdown source editor when the master switch is enabled, independently of
the paste setting. Show exact before/after destinations, removed parameters,
and line numbers. All safe proposals start selected; each can be deselected,
with select-all/none across paginated results. No network requests at any
point and no writes until Apply; Cancel or Escape writes nothing. Use the existing conversion lock;
recheck file identity, editor, note contents and cleaning rules, recompute
proposals and validate the selected batch. Apply destination-only edits in
a single undoable editor transaction, without title/YouTube conversion.
The same batch planner backs paste cleanup and future vault previews.

## Whole-vault preview
**Preview and clean links in entire vault** is explicit and requires the
master switch. Scan Markdown notes locally; show grouped proposals by path
with search, note selection and individual URL diffs. The initial selection
is empty. Apply only selected links. No URL fetches, no automatic changes,
and no edits to attachments, frontmatter, code or protected URLs. Ambiguous
split editors and read errors are reported. Store a fingerprint and proposed
changes per eligible note, not a copy of the complete vault. At apply,
recheck rule configuration, file identity, editor context and content hash;
recompute and validate the selected edits. Use one editor transaction for an
open source note and atomic Vault.process for a closed or Reading View note.
Skip stale or failed files; report their paths, successful file/link counts
and remaining notes. Stop requests take effect between notes; there is no
cross-vault rollback or global Undo. Backup warning and explicit selection
are mandatory. Cancellation before Apply writes nothing.

## Later stages
- Import processing only if separately enabled and tested.
- Desktop regression tests and Community review before release.

Issue #9 remains a separate technical work track. No minimum-version or
release change in the cleaner stages completed so far.
