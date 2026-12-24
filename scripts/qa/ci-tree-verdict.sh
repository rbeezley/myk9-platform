#!/usr/bin/env bash
# Decides whether a `main` push run of CI may skip its jobs because a pull
# request run already passed on exactly the code this commit holds (MYK9-2588).
#
# A `pull_request` run tests `refs/pull/N/merge`. When nothing else merged
# before the squash, the squash commit's TREE is that merge commit's tree, so
# re-running every suite on it proves nothing new. Keyed on the tree, never on
# the SHA (a squash commit has a different SHA than anything a PR run tested),
# and independent of the merge queue (scripts/qa/ci-queue-verdict.sh).
#
# The PR run records the tree it tested as a `ci-tested-tree` notice annotation
# on its `Smoke scope` job (.github/workflows/ci.yml, "Record the tested
# tree"). This script finds the merged PR for SHA and the latest CI run of
# the PR's head, which must be fully green, then reads that run's annotation
# and compares trees.
#
# Prints `tested=true` ONLY when every check below holds. EVERY doubt prints
# `tested=false`, so the full suite runs: a wrong answer here must cost runner
# time, never a false green on `main` (a commit reported green whose code was
# never tested).
#
#   SHA    the pushed commit (github.sha); required, 40 hex characters
#   REPO   owner/name (github.repository); required
#
# Writes `tested=<bool>` to $GITHUB_OUTPUT when set; always logs to stdout.
# Exits 0 in every case: the answer is the output, not the exit status.
set -uo pipefail

sha="${SHA:-}"
repo="${REPO:-}"

answer() {
  echo "tree-verdict: tested=$1 ($2)"
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    echo "tested=$1" >>"$GITHUB_OUTPUT"
  fi
  exit 0
}

[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || answer false "SHA '$sha' is not a full 40-character commit SHA"
[[ -n "$repo" ]] || answer false "REPO is not set"
command -v jq >/dev/null 2>&1 || answer false "jq is not installed"

# a. The tree this commit holds.
tree="$(gh api "repos/$repo/git/commits/$sha" --jq .tree.sha)" ||
  answer false "GitHub query for the tree of $sha failed"
[[ "$tree" =~ ^[0-9a-f]{40}$ ]] || answer false "tree '$tree' of $sha is not a 40-character SHA"

# b. Exactly one merged PR, whose merge commit is this one, into main, from
# this repository (a fork's PR run is not ours to reuse).
pulls="$(gh api "repos/$repo/commits/$sha/pulls")" ||
  answer false "GitHub query for the pull requests of $sha failed"
pr_count="$(jq 'if type == "array" then length else -1 end' <<<"$pulls")" ||
  answer false "pull request list for $sha is not valid JSON"
[[ "$pr_count" == "0" ]] && answer false "no pull request holds $sha (a direct push)"
[[ "$pr_count" == "1" ]] || answer false "$pr_count pull requests hold $sha; expected exactly one"

pr="$(jq -r --arg sha "$sha" --arg repo "$repo" '
  .[0]
  | select(.merged_at != null
      and .merge_commit_sha == $sha
      and .base.ref == "main"
      and .head.repo != null
      and .head.repo.full_name == $repo
      and (.head.sha | test("^[0-9a-f]{40}$"))
      and ((.head.ref // "") | length > 0))
  | "\(.number) \(.head.sha) \(.head.ref)"' <<<"$pulls")" ||
  answer false "pull request for $sha could not be read"
[[ -n "$pr" ]] ||
  answer false "the pull request is not a merged same-repository PR into main whose merge commit is $sha"
read -r pr_number head_sha head_ref <<<"$pr"

# b2. Migrations always rerun: the migration version guard compares against the
# refs as they are now, so a PR run's old answer cannot stand in for it. A truncated file
# list (the API caps it at 300) is a doubt.
commit_json="$(gh api "repos/$repo/commits/$sha")" ||
  answer false "GitHub query for the changed files of $sha failed"
file_info="$(jq -r '
  if (.files | type) == "array"
  then "\(.files | length) \([.files[].filename | select(startswith("supabase/migrations/"))] | length)"
  else empty end' <<<"$commit_json")" ||
  answer false "changed files of $sha are not valid JSON"
read -r file_count migration_count <<<"$file_info"
[[ "$file_count" =~ ^[0-9]+$ && "$migration_count" =~ ^[0-9]+$ ]] ||
  answer false "changed files of $sha could not be read"
((file_count < 300)) || answer false "$sha lists $file_count files; the list may be truncated"
((migration_count == 0)) ||
  answer false "$sha touches supabase/migrations; the migration guard reads current refs"

# c. The LATEST CI run of the PR head, and only that one. An older green run
# must never stand in for a newer one that failed, was cancelled or is still
# running: the newest run is the one that tested the PR's final code.
# A run is tied to the PR by its head branch and repository, never by its
# `pull_requests` list: GitHub empties that list once the PR is merged, which
# is always the case by the time this runs (MYK9-2588, first live merge #4556).
runs="$(gh api "repos/$repo/actions/runs?event=pull_request&head_sha=$head_sha&per_page=20")" ||
  answer false "GitHub query for PR #$pr_number CI runs failed"
latest="$(jq -r --arg head "$head_sha" --arg ref "$head_ref" --arg repo "$repo" '
  [.workflow_runs[]?
    | select(.path == ".github/workflows/ci.yml"
        and .head_sha == $head
        and .head_branch == $ref
        and .head_repository.full_name? == $repo)]
  | sort_by([(.run_number // 0), (.created_at // ""), .id]) | reverse
  | .[0] // empty
  | "\(.id) \(.status) \(.conclusion // "none")"' <<<"$runs")" ||
  answer false "CI run list for PR #$pr_number is not valid JSON"
[[ -n "$latest" ]] || answer false "PR #$pr_number has no CI run on its head $head_sha"
read -r run_id run_status run_conclusion <<<"$latest"
[[ "$run_id" =~ ^[0-9]+$ ]] || answer false "latest CI run id '$run_id' is not a number"
[[ "$run_status" == "completed" && "$run_conclusion" == "success" ]] ||
  answer false "latest CI run $run_id of PR #$pr_number is '$run_status'/'$run_conclusion', not a success"

# Jobs that must succeed in the run. The smoke jobs are judged separately.
required_names='["Smoke scope","Quality Checks","Test","Build"]'
# The ONLY reason that lets a skipped smoke job count. It must equal the reason
# the smoke-scope step in ci.yml writes (scripts/qa/ci-concurrency.test.ts
# pins that); any other reason, including the skip-smoke label, never counts.
smoke_ok_reason="no frontend/runtime files changed"

# d. Every job of the run's latest attempt.
jobs="$(gh api "repos/$repo/actions/runs/$run_id/jobs?per_page=100")" ||
  answer false "GitHub query for the jobs of run $run_id failed"
complete="$(jq -r '(.total_count // -1) as $t | ((.jobs // []) | length) as $n | if $t >= 0 and $t == $n then "yes" else "no" end' <<<"$jobs")" ||
  answer false "jobs of run $run_id are not valid JSON"
if [[ "$complete" != "yes" ]]; then
  answer false "run $run_id: job list is truncated or malformed"
fi

# Every job but the exempt ones concluded success (a draft run skips them).
# The report-only types drift job runs on main pushes only (MYK9-3443), so a PR
# run records it as skipped.
bad="$(jq -r --argjson req "$required_names" '
  [.jobs[]
    | select(.name != "Queue verdict" and .name != "A11y smoke" and .name != "E2E PR Smoke")
    | select(.conclusion != "success")
    | select(.name != "Supabase types drift (report-only)" or .conclusion != "skipped")
    | .name] as $notok
  | ([.jobs[].name] as $names | [$req[] | select(. as $r | $names | index($r) | not)]) as $missing
  | ($notok + ($missing | map("missing " + .))) | join(", ")' <<<"$jobs")" ||
  answer false "jobs of run $run_id could not be judged"
if [[ -n "$bad" ]]; then
  answer false "run $run_id: jobs not green: $bad"
fi

scope_job_id="$(jq -r '[.jobs[] | select(.name == "Smoke scope")] | if length == 1 then .[0].id else empty end' <<<"$jobs")" ||
  answer false "Smoke scope job of run $run_id could not be read"
[[ "$scope_job_id" =~ ^[0-9]+$ ]] || answer false "run $run_id: no single Smoke scope job"

# e. The tree the run recorded.
annotations="$(gh api "repos/$repo/check-runs/$scope_job_id/annotations?per_page=100")" ||
  answer false "GitHub query for the annotations of job $scope_job_id failed"
notice="$(jq -r '
  [.[] | select(.title == "ci-tested-tree") | .message] as $m
  | if ($m | length) == 1 then $m[0] else empty end' <<<"$annotations")" ||
  answer false "annotations of job $scope_job_id are not valid JSON"
re='^tree=([0-9a-f]{40}) smoke_run=(true|false) smoke_reason=(.*)$'
if [[ ! "$notice" =~ $re ]]; then
  answer false "run $run_id: no single well-formed ci-tested-tree notice"
fi
recorded_tree="${BASH_REMATCH[1]}"
smoke_run="${BASH_REMATCH[2]}"
smoke_reason="${BASH_REMATCH[3]}"
if [[ "$recorded_tree" != "$tree" ]]; then
  answer false "run $run_id tested tree $recorded_tree, not $tree"
fi

# Smoke jobs: green, or skipped only because the PR changed nothing a
# browser could see. `main` never honours the skip-smoke label, so a
# label-skipped PR's code was never smoke-tested. A smoke job skipped for any
# other reason (the MYK9SHOW_SMOKE_CI_ENABLED switch off included) runs the
# full suite: that costs runner time only, never a false green.
smoke_bad="$(jq -r --arg run "$smoke_run" --arg reason "$smoke_reason" --arg ok "$smoke_ok_reason" '
  [ "A11y smoke", "E2E PR Smoke" ] as $names
  | [ $names[] as $n
      | ([.jobs[] | select(.name == $n)]) as $found
      | if ($found | length) != 1 then $n + " missing"
        elif $found[0].conclusion == "success" then empty
        elif $found[0].conclusion == "skipped" and $run == "false" and $reason == $ok then empty
        else $n + " " + ($found[0].conclusion // "null") end ]
  | join(", ")' <<<"$jobs")" ||
  answer false "smoke jobs of run $run_id could not be judged"
if [[ -n "$smoke_bad" ]]; then
  answer false "run $run_id: smoke not proven: $smoke_bad"
fi

# f. A run that passed everything on exactly this tree.
answer true "PR #$pr_number run $run_id tested tree $tree"
