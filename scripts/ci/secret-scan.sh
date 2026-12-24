#!/usr/bin/env bash
# Fail when a commit in BASE..HEAD adds something that looks like a credential
# (MYK9-3446). Rules: .gitleaks.toml. Accepted history: .gitleaksignore.
#
#   bash scripts/ci/secret-scan.sh <base-sha> <head-sha>
#
# GitHub's own secret scanning and push protection also cover this repository;
# this check is the one that sees generic JWTs and fails a pull request.
# Set GITLEAKS_BIN to use an installed binary instead of downloading.
set -euo pipefail

VERSION=8.30.0
SHA256=79a3ab579b53f71efd634f3aaf7e04a0fa0cf206b7ed434638d1547a2470a66e # linux x64

base=${1-}
head=${2:?usage: secret-scan.sh <base-sha> <head-sha>}
root=$(git rev-parse --show-toplevel)
config=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/.gitleaks.toml

bin=${GITLEAKS_BIN-}
if [[ -z $bin ]]; then
  # Only the download is cached, and it is checked on every run. It is checked
  # and unpacked in a directory no one else can write to, never run from cache.
  cache=${RUNNER_TEMP:-${TMPDIR:-/tmp}}/gitleaks-$VERSION.tar.gz
  private=$(mktemp -d)
  trap 'rm -rf "$private"' EXIT
  if ! cp "$cache" "$private/gitleaks.tar.gz" 2>/dev/null; then
    curl -sSfL --retry 3 -o "$private/gitleaks.tar.gz" \
      "https://github.com/gitleaks/gitleaks/releases/download/v$VERSION/gitleaks_${VERSION}_linux_x64.tar.gz"
  fi
  echo "$SHA256  $private/gitleaks.tar.gz" | sha256sum -c - >/dev/null
  tar -xzf "$private/gitleaks.tar.gz" -C "$private" gitleaks
  cp "$private/gitleaks.tar.gz" "$cache" 2>/dev/null || true
  bin=$private/gitleaks
fi

# A range that git cannot read must never look like a clean scan.
git -C "$root" rev-parse --verify --quiet "$head^{commit}" >/dev/null ||
  { echo "secret-scan: head commit '$head' is not available" >&2; exit 2; }
[[ $base =~ ^0+$ ]] && base= # git's "no previous commit"
if [[ -n $base ]] && git -C "$root" rev-parse --verify --quiet "$base^{commit}" >/dev/null; then
  range="$base..$head"
elif ! git -C "$root" rev-parse --verify --quiet origin/main >/dev/null; then
  range="$head" # nothing to compare with: scan all of its history
elif ! git -C "$root" merge-base --is-ancestor "$head" origin/main; then
  range="$head --not origin/main" # new or rewritten branch: all of its own commits
elif [[ -z $base ]]; then
  range="-1 $head" # new branch with no commits of its own
else
  # main was rewritten, so what this push added cannot be worked out.
  echo "secret-scan: base commit '$base' is not available on main" >&2
  exit 2
fi

# --diff-merges=remerge: also scan what a merge conflict resolution typed in,
# without rescanning everything the merge brought from the other branch.
status=0
"$bin" git "$root" --config "$config" --log-opts="--diff-merges=remerge $range" \
  --redact=100 --no-banner --verbose --exit-code 3 || status=$?

if [[ $status -eq 3 ]]; then
  cat >&2 <<'MSG'
secret-scan: possible credential in this change.
  Real: rotate it now (the repository is public), then remove it from the branch's history.
  False positive or test fixture: add the Fingerprint printed above to .gitleaksignore,
    in any commit, WITHOUT its leading commit id and colon (leaving file:rule:line).
    With the id, it stops matching once a squash merge gives the line a new commit.
    That entry accepts anything this rule finds on that line, so use it only for a
    fake value. Or amend or rebase so that `gitleaks:allow` is on the line in the
    commit that introduced it; adding the comment in a later commit does not clear it.
  A later commit that only deletes the line does not clear the finding either.
MSG
fi
exit "$status"
