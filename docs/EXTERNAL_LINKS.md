# External links: path boundary

Audit A04/A08/A11, first stage.

- src/external-links/paths.ts owns path validation, URI conversion, link
  formats and known executable extensions. It does not import Obsidian or
  Electron and performs no filesystem access.
- src/external-links/open.ts owns filesystem metadata checks and the decision
  to open or reveal. externalPlatform.ts remains the Electron adapter.
- externalLinks.ts retains editor/UI integration and re-exports its previous
  functions and types for compatibility. No editor parser changes here.

Both link creation and opening now require the same local absolute path
grammar. Windows drive-relative, current-drive, UNC/device namespaces,
alternate data streams, reserved device names and ambiguous trailing dots
or spaces are rejected. POSIX double-slash host-like paths and control
characters are rejected before normalization. Local path round trips keep
literal POSIX backslashes, percent signs, fragment delimiters and trailing
spaces. No native Windows test is implied by lexical win32 tests.

Opening resolves the canonical path, rejects non-regular/non-directory
objects and checks known executable extensions and Unix execution bits.
Reveal still selects the original path; ordinary opening passes the checked
canonical path. This intentionally changes opening of ordinary symlinks.
This is not a security sandbox: remote mounts/mapped drives, OS file
associations, reparse points, filesystem races and malicious file contents
cannot be comprehensively ruled out by lexical checks or Electron shell
APIs. Open only trusted files. Native shell behavior requires actual tests
on the supported operating systems. The native picker falls back to manual
entry if absent, rejected, canceled or malformed.

Regression tests use synthetic paths, a temporary local FIFO and symlinks,
and mocked Electron calls. No real shell launch or GUI is exercised.
Remaining UI separation, label parsing edge cases and platform-specific
behavior are separate work. No new dependencies or version bump.
