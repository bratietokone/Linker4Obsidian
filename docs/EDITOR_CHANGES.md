# Automatic editor changes

Audit A03. Automatic transformations receive separate nonempty changed
ranges in the original post-edit document coordinates, rather than their
envelope. A Wiki link must overlap an actual range; a standalone YouTube
URL may also be completed by whitespace inserted at its end.
A multiline insertion is recognized even if its first line has no link.

The transformer returns ordered, non-overlapping edits alongside the
resulting text and count. Wiki changes insert only the embed marker;
YouTube changes replace only the standalone token (a combined same-line
transformation can replace that line). CodeMirror applies the list in one
transaction and maps selections through the edits. Unchanged text between
disjoint ranges is not rewritten.

Regression tests exercise actual CodeMirror state/change transactions
with mocked editor events, exact offsets, CRLF string transformations,
adjacent typing, newline completion, multiple changes on one line and
multiline paste. Native undo/selection behavior and originating editor
identity (A06) still require separate validation. No new dependencies.
This branch is based on main and must be integrated with PR #28's
protected Markdown changes and PR #31's manual conversion work before
desktop acceptance.
