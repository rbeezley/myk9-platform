#!/usr/bin/env bash
# Publishes the prebuilt output to Vercel production and keeps the CLI's debug
# log for a failed publish (MYK9-2605).
#
# On 2026-11-29 and 2026-11-30 the deploy step failed 8 of 11 times: the CLI
# finished uploading, hung almost exactly five minutes and died with "Error:
# fetch failed", and the log never said which request failed or why.
#
# The script runs `vercel deploy --prebuilt --prod --yes --debug` once. stdout
# carries the deployment URL; the debug log goes to stderr, which is kept in a
# file. It succeeds on exit 0 AND exactly one distinct stdout line that is
# `https://<host>` (other lines are ignored): it appends url=<url> to
# $GITHUB_OUTPUT (when set) and prints "Deployed: <url>". Anything else fails
# the step: it prints the first 20 lines of stdout and the last 200 lines of the
# debug log (each line cut to 500 characters, inside GitHub's stop-commands
# pair so a line starting with `::` is inert), one line naming the failure, and
# exits 1. Debug output is printed only on failure because this repository and
# its Actions logs are public.
#
#   VERCEL_CLI    required, the pinned CLI package (e.g. vercel@59)
#   VERCEL_TOKEN  required, never printed by this script
set -euo pipefail

cli="${VERCEL_CLI:?VERCEL_CLI is required}"
: "${VERCEL_TOKEN:?VERCEL_TOKEN is required}"
work_dir="${RUNNER_TEMP:-$(mktemp -d)}"
out_file="$work_dir/vercel-deploy.out"
err_file="$work_dir/vercel-deploy.err"

# Prints CLI-written text, each line cut to 500 characters, with workflow
# commands disabled.
print_inert() {
  local token
  token="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  echo "::stop-commands::$token"
  cut -c1-500 | awk 1
  echo "::$token::"
}

exit_code=0
pnpm dlx "$cli" deploy --prebuilt --prod --yes --debug --token="$VERCEL_TOKEN" >"$out_file" 2>"$err_file" || exit_code=$?

urls="$(tr -d '\r' <"$out_file" | { grep -E '^https://[A-Za-z0-9.-]+$' || true; } | sort -u)"
if [[ $exit_code -eq 0 && -n "$urls" && "$urls" != *$'\n'* ]]; then
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    echo "url=$urls" >>"$GITHUB_OUTPUT"
  fi
  echo "Deployed: $urls"
  exit 0
fi

echo "::group::vercel deploy failed (exit status $exit_code)"
echo "First 20 lines of the CLI's stdout:"
if [[ -s "$out_file" ]]; then
  head -n 20 "$out_file" | print_inert
else
  echo "(no stdout)"
fi
echo "Last 200 lines (each cut to 500 characters) of the CLI's debug output:"
tail -n 200 "$err_file" | print_inert
echo "::endgroup::"
if [[ $exit_code -ne 0 ]]; then
  echo "vercel deploy failed with exit status $exit_code." >&2
else
  echo "vercel deploy exited 0 but printed no single deployment URL." >&2
fi
exit 1
