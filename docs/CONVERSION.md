# Confirmed conversion plans

Audit A01/A07, first stage. A preview captures the note path, input and
output SHA-256 fingerprints, change count and conversion-relevant settings.
The vault-wide scan does not retain whole note copies. Apply recomputes
only against the matching input and accepts only the confirmed result.
Renames, deletion/replacement, changed content, changed conversion settings
or a changed resolution result invalidate the plan. Run preview again.

The vault-wide operation is per-note, not all-or-nothing. Changed or
ambiguous notes are skipped and counted in the final notice. Closed notes
use vault.process with checks inside its callback; open notes use one
editor transaction with minimal per-line changes. Multiple distinct open
editors of the same note are skipped conservatively. One preview/apply
operation is allowed at a time; cancel releases the operation guard.

No changes to link rules, formats or minimum Obsidian version. This does
not provide a global vault lock, filesystem transaction or guarantee
against other plugins or OS races after the checked write. A03 disjoint
automatic editor ranges and A06 originating editor lookup remain separate.
Native editor undo/selection and asynchronous Obsidian behavior need the
isolated desktop acceptance tests. Tests use synthetic notes and mocked
Obsidian APIs.
