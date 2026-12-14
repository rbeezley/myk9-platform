#!/usr/bin/env bash
# MYK9-3041: `gh` stand-in for the Codex review workflow (GH_BIN). codex-review.sh
# and post-review-gate.sh ask `gh pr view --json ...` with no PR number and rely on
# the current branch, but the workflow reviews a detached checkout of a PR head.
# This inserts REVIEW_PR_NUMBER there and passes every other call through.
set -euo pipefail
if [ "${1:-}" = "pr" ] && [ "${2:-}" = "view" ] && [ "${3:-}" != "" ] && [ "${3#-}" != "${3}" ]; then
  : "${REVIEW_PR_NUMBER:?REVIEW_PR_NUMBER is required}"
  exec gh pr view "$REVIEW_PR_NUMBER" "${@:3}"
fi
exec gh "$@"
