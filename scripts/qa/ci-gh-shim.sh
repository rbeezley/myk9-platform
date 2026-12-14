#!/usr/bin/env bash
# MYK9-3041: `gh` stand-in for the Codex review workflow (GH_BIN).
# 1. codex-review.sh and post-review-gate.sh ask `gh pr view --json ...` with no PR
#    number and rely on the current branch, but the workflow reviews a detached
#    checkout of a PR head. REVIEW_PR_NUMBER is inserted there.
# 2. Every comment is checked before it is published: if its text contains a
#    GitHub token or any value listed in CI_SHIM_SECRETS_FILE (the Codex login
#    file's strings), the call is refused, so reviewer output can never carry a
#    credential into a public PR.
# Every other call passes through.
set -euo pipefail
if [ "${1:-}" = "pr" ] && [ "${2:-}" = "comment" ]; then
  secrets=("${OPENAI_API_KEY:-}" "${GH_TOKEN:-}" "${GITHUB_TOKEN:-}")
  if [ -n "${CI_SHIM_SECRETS_FILE:-}" ] && [ -r "$CI_SHIM_SECRETS_FILE" ]; then
    while IFS= read -r line; do secrets+=("$line"); done < "$CI_SHIM_SECRETS_FILE"
  fi
  for secret in "${secrets[@]}"; do
    if [ "${#secret}" -ge 8 ]; then
      for arg in "${@:3}"; do
        case "$arg" in
          *"$secret"*) echo "ci-gh-shim: refusing to post a comment that contains a credential" >&2; exit 97 ;;
        esac
      done
    fi
  done
fi
if [ "${1:-}" = "pr" ] && [ "${2:-}" = "view" ] && [ "${3:-}" != "" ] && [ "${3#-}" != "${3}" ]; then
  : "${REVIEW_PR_NUMBER:?REVIEW_PR_NUMBER is required}"
  exec gh pr view "$REVIEW_PR_NUMBER" "${@:3}"
fi
if [ "${1:-}" = "pr" ] && [ "${2:-}" = "comment" ]; then
  # Keep the URL `gh pr comment` prints (it ends in #issuecomment-<id>) so the
  # workflow can bind the evidence artifact to the exact comment that was posted.
  code=0
  out="$(gh "$@")" || code=$?
  printf '%s\n' "$out"
  if [ "$code" -eq 0 ] && [ -n "${REVIEW_COMMENT_URLS_FILE:-}" ]; then
    printf '%s\n' "$out" >> "$REVIEW_COMMENT_URLS_FILE"
  fi
  exit "$code"
fi
exec gh "$@"
