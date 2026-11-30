#!/usr/bin/env bash
# Publishes the prebuilt output to Vercel production, with a narrow retry (MYK9-2605).
#
# On 2026-11-29 and 2026-11-30 the deploy step failed 8 of 11 times: the CLI
# finished uploading, then hung almost exactly five minutes and died with
# "Error: fetch failed". The old step had no debug output and no retry, so a
# failure said nothing about which request hung and cost a full rebuild.
#
# Each attempt runs `vercel deploy --prebuilt --prod --yes --debug`. stdout
# carries the deployment URL; the debug log goes to stderr, which is kept in a
# file and printed (the last 200 lines, each cut to 500 characters) only when the attempt fails: this repository
# and its Actions logs are public, so a successful run prints no debug output.
#
# One rule decides each attempt. A deployment URL on stdout is the CLI's own
# statement that a deployment exists, so:
#   success       exit 0 AND exactly one distinct stdout line `https://<host>`
#                 (other lines are ignored)
#   retryable     a NON-ZERO exit AND no stdout line that looks like a URL (the
#                 failure on record: the hang came before the CLI printed any).
#                 Attempt 1 only: wait VERCEL_DEPLOY_RETRY_WAIT_SECONDS (default
#                 30) and run attempt 2. A retryable attempt 2 fails the step.
#   not retryable everything else (exit 0 without exactly one URL, or a
#                 non-zero exit that printed a URL). The step fails at once:
#                 a second attempt could publish a second deployment.
# CLI output is printed inside GitHub's stop-commands pair so a line starting
# with `::` in it is inert.
#
#   VERCEL_CLI    required, the pinned CLI package (e.g. vercel@59)
#   VERCEL_TOKEN  required, never printed by this script
#
# On success appends url=<url> to $GITHUB_OUTPUT (when set) and prints
# "Deployed: <url>". Exits 1 when the step fails.
set -euo pipefail

cli="${VERCEL_CLI:?VERCEL_CLI is required}"
: "${VERCEL_TOKEN:?VERCEL_TOKEN is required}"
retry_wait="${VERCEL_DEPLOY_RETRY_WAIT_SECONDS:-30}"
work_dir="${RUNNER_TEMP:-$(mktemp -d)}"

deployed_url=""

# Prints CLI-written text, each line cut to 500 characters, with workflow
# commands disabled.
print_inert() {
  local token
  token="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  echo "::stop-commands::$token"
  cut -c1-500 | awk 1
  echo "::$token::"
}

# One attempt. Returns 0 and sets deployed_url on success, 1 when retryable
# (non-zero exit, no URL line on stdout), 2 when not retryable. The caller uses
# `|| rc=$?`, so a failing command cannot end the script under errexit.
attempt() {
  local n="$1" rc=0 err_file out_file urls
  err_file="$work_dir/vercel-deploy-attempt-$n.err"
  out_file="$work_dir/vercel-deploy-attempt-$n.out"
  pnpm dlx "$cli" deploy --prebuilt --prod --yes --debug --token="$VERCEL_TOKEN" >"$out_file" 2>"$err_file" || rc=$?
  urls="$(tr -d '\r' <"$out_file" | { grep -E '^https://[A-Za-z0-9.-]+$' || true; } | sort -u)"
  if [[ $rc -eq 0 && -n "$urls" && "$urls" != *$'\n'* ]]; then
    deployed_url="$urls"
    return 0
  fi
  echo "::group::vercel deploy attempt $n failed (exit status $rc)"
  if [[ $rc -eq 0 || -n "$urls" ]]; then
    echo "The CLI did not finish with exactly one deployment URL and exit status 0."
    echo "First 20 lines of the CLI's stdout for attempt $n:"
    head -n 20 "$out_file" | print_inert
  fi
  echo "Last 200 lines (each cut to 500 characters) of the CLI's debug output for attempt $n:"
  tail -n 200 "$err_file" | print_inert
  echo "End of debug output for attempt $n."
  echo "::endgroup::"
  if [[ $rc -eq 0 || -n "$urls" ]]; then return 2; fi
  return 1
}

no_url_exit() {
  echo "The CLI did not finish with exactly one deployment URL and exit status 0, so a deployment may exist. This step did not retry. Check what production serves (https://myk9show.com/build-sha.txt) before running again, and start a fresh Deploy myK9Show run without rebuild_live, which skips the publish when production already serves the commit; re-running this run repeats its inputs." >&2
  exit 1
}

rc=0
attempt 1 || rc=$?
if [[ $rc -eq 2 ]]; then no_url_exit; fi
if [[ $rc -eq 1 ]]; then
  echo "Attempt 1 failed; retrying once in ${retry_wait}s without rebuilding."
  sleep "$retry_wait"
  rc=0
  attempt 2 || rc=$?
  if [[ $rc -eq 2 ]]; then no_url_exit; fi
  if [[ $rc -eq 1 ]]; then
    echo "Both vercel deploy attempts failed, and the state of production is not known from this step. Check what production serves (https://myk9show.com/build-sha.txt) before running again, and start a fresh Deploy myK9Show run without rebuild_live, which skips the publish when production already serves the commit; re-running this run repeats its inputs." >&2
    exit 1
  fi
fi

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "url=$deployed_url" >>"$GITHUB_OUTPUT"
fi
echo "Deployed: $deployed_url"
