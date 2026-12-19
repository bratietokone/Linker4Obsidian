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

## Later stages
- Validated persisted rules and localized native rule editor (EN/RU/ES/zh-CN).
- Explicit command/context menu, exact destination edits and stale guards.
- Opt-in paste coordination, preserving labels and existing automation.
- Current-note and whole-vault previews; no implicit network or bulk writes.
- Import processing only if separately enabled and tested.
- Desktop regression tests and Community review before release.

Issue #9 remains a separate technical work track. No minimum-version or
release change in stage 1.
