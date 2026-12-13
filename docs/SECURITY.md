# Development security and privacy

Linker is a public Obsidian plugin. Never commit credentials, private vault
content, real local paths, private device identifiers, or diagnostic output
from a personal Obsidian session. Use synthetic fixtures and placeholder paths.
These controls are development-only; they are not shipped with the plugin.

## Local checks before a commit

Install Gitleaks from its official releases or your trusted package manager.
Use a version supporting `gitleaks git --staged`. From the repository root:

    gitleaks git --staged --redact=100 --no-banner

To scan all locally reachable refs:

    gitleaks git --log-opts="--all" --redact=100 --no-banner .

### Optional repository-managed Git hook

First inspect your existing hook configuration:

    git config --show-origin --get core.hooksPath
    git rev-parse --git-path hooks/pre-commit

If you already use custom hooks, integrate the staged scan into them rather
than replacing them. If no custom hooks are configured and no existing hooks
need preserving, opt in:

    git config --local core.hooksPath .githooks

The pre-commit hook blocks commits if Gitleaks fails or detects a secret.
It never installs software or contacts a service. To restore the default
hook location (only if you had no previous local override):

    git config --local --unset core.hooksPath

Hooks are local, opt-in, and bypassable. CI remains a separate layer.

To exercise the real hook with synthetic data in a disposable repository:

    bash tests/security-hook.test.sh

This requires Git, Gitleaks, Bash and OpenSSL. CI runs the same test using
its existing pinned scanner container. No real private values or test
credentials are committed, and the fixture repository is removed on exit.

### Optional private-data checks

Store literal values in a local file, not in this public repository.
For example, from the repository root:

    patterns=$(git rev-parse --git-path linker-private-patterns)
    (umask 077; touch "$patterns")
    chmod 600 "$patterns"
    "${EDITOR:-vi}" "$patterns"

Add one non-empty literal per line, such as a private username, host name,
home directory, private email, or an exact private address. Do not copy
credentials into this file. Avoid broad patterns such as "user" that would
also match ordinary code. Remove blank lines.

When enabled, the hook checks the full staged index (tracked text files),
case-insensitively, for these literals. It prints filenames only, not matched
lines, and blocks a commit on matches or scan errors. An absent or empty file
disables this optional check. This does not scan filenames, commit messages,
binary contents, archives, or historical snapshots.

Before pushing, optionally repeat the full-history Gitleaks scan. Review
`git status` and the staged diff locally; .gitignore is not a security boundary
and does not untrack files already in Git.

## Development dependency maintenance

The root lockfile audit on 2026-12-13 reported zero known vulnerabilities
after updating cross-spawn, eslint-plugin-obsidianmd and compatible
transitive packages. The scoped npm override for
@microsoft/eslint-plugin-sdl's eslint-plugin-n dependency replaces its older fixed version with
^17.21.2, which removes the affected minimatch dependency from that chain.
Reassess the override when upgrading eslint-plugin-obsidianmd; remove it
when no longer needed. Do not apply forced npm audit downgrades.
The updated lint tooling requires Node.js 22.13+ within the Node 22 series.
An audit result is a snapshot, not a guarantee of security.
The experimental E2E lockfile update also reported zero findings on
2026-12-13. Its temporary overrides cross some upstream compatibility
ranges; see the E2E README for rationale and required desktop validation.

## CI and release safety

CI scans fetched Git history using a digest-pinned Gitleaks container with
redaction, read-only repository access, and no network during the scan.
A failed scan stops the verification job. Never upload an unredacted report
or paste a discovered secret into a public issue or PR. Gitleaks does not
guarantee detection of all secrets or arbitrary personal data.

If a real secret has already been published, revoke or rotate it immediately.
Review Git history, artifacts, release files and caches before deciding on
history cleanup. Do not assume deleting a current file removes old exposure.

Use the isolated temporary Obsidian profile and vault for E2E checks.
These are application-level isolation, not a filesystem sandbox. Prefer a
separate disposable VM without private files, credentials or clipboard sharing
even if the E2E audit reports zero findings. CI audits the root and E2E
lockfiles separately; advisory findings and unavailable audit results require
review even when CI succeeds.
Native paste shortcuts must never run in a normal desktop session without
independently verified clipboard isolation. Screenshots, state dumps and
clipboard content from failures may be sensitive; inspect locally and do not
publish them. See [desktop E2E guidance](../tests/e2e/README.md).

Release only with maintainer approval; keep version changes separate from
maintenance work. Preserve existing published releases and tags unless a
specific incident requires action.
