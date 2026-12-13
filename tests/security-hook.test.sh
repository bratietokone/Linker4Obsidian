#!/usr/bin/env bash
# Test the real hook in a disposable repository. Never stage fixtures in Linker.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
command -v gitleaks >/dev/null
command -v openssl >/dev/null
sh -n "$root/.githooks/pre-commit"

# Do not inherit a caller's repository/index or Git configuration.
while IFS= read -r name; do
  unset "$name"
done < <(git rev-parse --local-env-vars)
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
umask 077
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cp "$root/.githooks/pre-commit" "$tmp/hook"
cd "$tmp"
git init -q
git -c user.name=Test -c user.email=test@example.com \
  -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit --allow-empty -qm 'Initial fixture'

expect_block() {
  local label=$1 expected=$2 output status=0
  output=$(./hook 2>&1) || status=$?
  if [[ "$status" != 1 || "$output" != *"$expected"* ]]; then
    printf 'FAIL: %s (status %s; unexpected diagnostic)\n' "$label" "$status" >&2
    exit 1
  fi
  printf 'PASS: %s\n' "$label"
}

printf '%s\n' 'Normal test content' > test.txt
git add test.txt
./hook
echo 'PASS: safe staged content accepted'

printf '%s\n' 'SyntheticPrivateIdentifier98765' > .git/linker-private-patterns
printf '%s\n' 'syntheticprivateidentifier98765' > test.txt
git add test.txt
expect_block 'private literal blocked (case insensitive)' 'Commit blocked: private patterns found'
# The working tree may differ from the index. Only the staged version matters.
printf '%s\n' 'Normal test content' > test.txt
git add test.txt
printf '%s\n' 'SyntheticPrivateIdentifier98765' > test.txt
./hook
echo 'PASS: unstaged private literal does not block a safe index'

printf '\n' > .git/linker-private-patterns
expect_block 'blank pattern rejected' 'Remove blank lines'
rm .git/linker-private-patterns

# Assemble a nonfunctional token only at runtime, never store one in source.
printf 'token=ghp_%s\n' "$(openssl rand -hex 18)" > test.txt
git add test.txt
expect_block 'synthetic secret blocked by Gitleaks' 'leaks found: 1'

echo 'All security hook tests passed.'
