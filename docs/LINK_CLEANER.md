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
links without writing. No network calls, automatic cleaning or clipboard
changes. Manual cleaning does not trigger automatic Wiki/YouTube conversion.

## Later stages
- Opt-in paste coordination, preserving labels and existing automation.
- Current-note and whole-vault previews; no implicit network or bulk writes.
- Import processing only if separately enabled and tested.
- Desktop regression tests and Community review before release.

Issue #9 remains a separate technical work track. No minimum-version or
release change in stages 1–3.
