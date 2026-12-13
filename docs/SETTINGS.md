# Persisted settings

Linker stores preferences in Obsidian's plugin data.json. The settings model
in src/settings/model.ts validates the loaded JSON at the plugin boundary.

- Known boolean, string and enum fields are checked without coercion.
- Missing or invalid values use the existing 0.5.1 defaults independently.
- File-type rules are checked independently; valid rules and disabled
  switches are preserved, including automaticYouTube and pasteYouTube.
- Each instance receives a separate rules object. Unknown own JSON keys
  are retained for compatibility but are not interpreted by current code.
- Loading settings does not write or migrate data.json; normal explicit
  settings saves write the normalized values.
- No new storage format, settings keys, dependencies or version bump.

Scope: parsed JSON values returned by Obsidian loadData(). Handling read
failures or invalid JSON syntax thrown by Obsidian itself is not changed.
The normalizer does not decide when automatic transformations are allowed;
existing defaults and transformation logic are unchanged.

Audit A05: tested by the existing integration suite, using synthetic JSON,
plugin load/save/reload mocks, corrupted values, valid historical settings,
and isolated rules objects. Native settings UI regression remains part of
the normal desktop acceptance tests.
