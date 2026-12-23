# Module boundaries

Refactoring checkpoint after integration of PRs #27–32. Existing plugin
entry point and __test exports remain compatible. This step moves code
without changing link rules, UI, persisted settings or command behavior.

| Module | Responsibility |
| --- | --- |
| main.ts | Plugin lifecycle, external command registration and module wiring |
| conversion/controller.ts | Manual command registration, preview locks, confirmed note/vault writes |
| settings/model.ts | Persisted settings validation and types |
| settings/tab.ts | Native settings UI, narrow host interface |
| locales/translate.ts | UI locale resolution and interpolation |
| wiki-links/rules.ts | File extensions and Wiki link classification; narrow metadata resolver |
| youtube/embed.ts | YouTube URL normalization |
| conversion/transform.ts | Text and exact edit planning, no UI or vault writes |
| conversion/plan.ts | Confirmed conversion fingerprints and validated transformation results |
| conversion/confirmation.ts | Preview examples and confirmation dialog |
| markdown/ | Protected line/document scanning |
| editor/automatic.ts | Automatic conversion listeners, live settings and per-editor reentrancy guards |
| editor/changes.ts | Shared changed-range and edit types |
| editor/source-view.ts | Resolve an unambiguous source editor for manual link actions |
| web-links/cleaner/clean.ts | Pure offline URL cleaning rules and protected-URL detection |
| web-links/cleaner/manual-plan.ts | Single-link selection and exact destination edit planning |
| web-links/cleaner/manual.ts | Explicit cleaner command/menu registration and stale-target guard |
| web-links/cleaner/batch-plan.ts | Offline exact destination proposals, selected-batch validation and recheck |
| web-links/cleaner/paste-plan.ts | Complete-paste range adapter for the shared batch planner |
| web-links/cleaner/current.ts | Source-note preview, shared conversion lock and stale-plan validation |
| web-links/cleaner/current-modal.ts | Paginated selectable URL diffs, cancellation and explicit apply |
| web-links/cleaner/preview-row.ts | Shared exact before/after URL row rendering |
| web-links/cleaner/vault-operation.ts | Offline vault scan, per-note fingerprints, selected editor edits and atomic disk writes |
| web-links/cleaner/vault-modal.ts | Searchable note groups, individual link selection, progress, stop and results |
| web-links/cleaner/vault.ts | Vault command, shared preview lock and lifecycle |
| web-links/cleaner/paste-filter.ts | Opt-in CodeMirror transaction filter before title and embed processing |
| external-links/ | Local path validation and filesystem opening |
| external-links/reading-view.ts | Per-window Reading View click delegation and cleanup |
| externalLinks.ts | External link editor and modal integration |
| externalPlatform.ts | Electron adapter |

Dependency direction: UI/orchestration calls transformation and path rules,
not the reverse. The transformation bundle requires no runtime Obsidian,
Electron or CodeMirror imports; unit tests exercise it independently.
No new dependencies. Automatic conversion now uses the public editorInfoField
and editor-paste event context rather than a global active file. Deferred
edits recheck the document, focus, file identity, captured path and editor.
The controlled split-pane desktop scenario passed. Reading View click
listeners now follow workspace window open/close and plugin unload, with
cross-window element handling. The controlled popout desktop scenario passed. Native shell launch and
performance measurements remain pending. Automatic updates ignore history
replay, and multi-selection paste is delegated to the editor. No claim of complete Markdown coverage.

External-link decoration parsing is cached by immutable CodeMirror Text
identity in a weak map local to the extension. Selection-only transactions
reuse parsed ranges; changed documents use full scans except for a conservative neutral-line
edit fast path that maps existing ranges through the transaction. This
retains Markdown block/comment protection. Decoration generation remains separate
from parsing and uses the current cursor and live settings.
