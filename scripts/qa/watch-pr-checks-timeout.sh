#!/bin/bash
# Sourced by watch-pr-checks.sh (never run directly): says "timed out" for a
# cancelled job that ran for its whole `timeout-minutes` (MYK9-2799).
#
# WHY: GitHub records a job that hits its own time limit as `cancelled`, and the
# run inherits it. A cancelled job that a newer push superseded reads the same.
# Eight `main` runs in 2026-10 were read as a failed concurrency fix when each
# was one job hitting its 30-minute cap (docs/lessons/README.md#cancelled-may-be-timeout).
# The tell is the duration: a timed-out job's startedAt..completedAt span is its cap.
#
# Reporting only. The verdict and every exit code are unchanged.
#
# A job with no `timeout-minutes` is compared with GitHub's default of 360
# minutes. A cancelled job whose name matches no job in the workflow files
# (renamed, or from another branch) gets no label rather than a guess.

TIMEOUT_DEFAULT_MINUTES=360
# A job's span is its cap plus a little runner overhead; a push-superseded
# cancel landing within this window of the cap is indistinguishable from it.
TIMEOUT_TOLERANCE_SECONDS=90

# job_limits [workflows-dir]: a JSON array of {workflow, name, minutes} for every
# job in the workflow files. `workflow` is the file's top-level `name:` (the
# check row's workflowName): two files can each define a job called `proof`. `name` is the job's `name:` or, without one, its key; a
# `${{ ... }}` in a name (a matrix) stays in it and is matched as a wildcard.
# `minutes` is null when the job sets no `timeout-minutes`.
job_limits() {
  local dir="${1:-$(dirname "${BASH_SOURCE[0]}")/../../.github/workflows}"
  # Job keys sit at two spaces under `jobs:`; `name:` and `timeout-minutes:` at four.
  awk '
    function flush() { if (key != "") printf "%s\t%s\t%s\n", wf, (nm != "" ? nm : key), mins; key = ""; nm = ""; mins = "" }
    function clean(s) { sub(/[ \t]+#.*$/, "", s); gsub(/^[ \t]+|[ \t]+$/, "", s); if (s ~ /^".*"$/ || s ~ /^\047.*\047$/) s = substr(s, 2, length(s) - 2); return s }
    FNR == 1 { flush(); injobs = 0; wf = "" }
    /^name:/ { s = $0; sub(/^name:/, "", s); wf = clean(s); next }
    /^jobs:/ { injobs = 1; next }
    /^[^ #]/ { flush(); injobs = 0 }
    injobs && /^  [A-Za-z0-9_-]+:/ { flush(); key = $0; sub(/^  /, "", key); sub(/:.*/, "", key); next }
    injobs && key != "" && /^    name:/ { s = $0; sub(/^    name:/, "", s); nm = clean(s); next }
    injobs && key != "" && /^    timeout-minutes:/ { s = $0; sub(/^    timeout-minutes:/, "", s); mins = clean(s); next }
    END { flush() }
  ' "$dir"/*.yml "$dir"/*.yaml 2>/dev/null |
    jq -Rsc '[split("\n")[] | select(length > 0) | split("\t")
              | {workflow: .[0], name: .[1], minutes: ((.[2] // "") | if test("^[0-9]+$") then tonumber else null end)}]'
}

# timeout_notes <rollup-json> <limits-json>: one line per CURRENT attempt whose
# conclusion is CANCELLED and whose name matches a known job. Pure. Echoes
# nothing when there is nothing to say. A job is matched on workflow AND name.
timeout_notes() {
  printf '%s' "$1" | jq -r --argjson limits "$2" --argjson dflt "$TIMEOUT_DEFAULT_MINUTES" \
    --argjson tol "$TIMEOUT_TOLERANCE_SECONDS" "$JQ_DEFS"'
    def pattern: "^" + (gsub("(?<c>[.^$*+?()\\[\\]{}|\\\\])"; "\\\(.c)") | gsub("\\\\\\$\\\\\\{\\\\\\{.*?\\\\\\}\\\\\\}"; ".+")) + "$";
    def secs($t): ($t | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601);
    . as $r
    | ($r | current)[]
    | select((.conclusion // "") == "CANCELLED" and ((.startedAt // "") != "") and ((.completedAt // "") != ""))
    | . as $row
    | ([$limits[] | select(.workflow == ($row.workflowName // "") and (.name as $n | $row.name | test($n | pattern)))] | first) as $job
    | select($job != null)
    | ($job.minutes // $dflt) as $cap
    | ((secs($row.completedAt) - secs($row.startedAt))) as $ran
    | if (($ran - $cap * 60) | fabs) <= $tol
      then "\($row.name): timed out at \($cap) minutes (ran \($ran / 60 | floor)m\($ran % 60)s); the job hit its own limit, a newer push did not cancel it"
      else "\($row.name): cancelled after \($ran / 60 | floor)m\($ran % 60)s of its \($cap)-minute limit (superseded or cancelled by hand, not a timeout)"
      end' 2>/dev/null
}

# timeout_self_test: prints each failure, returns 1 if any.
timeout_self_test() {
  local ok=0 got limits='[{"workflow":"CI","name":"Test","minutes":30},{"workflow":"CI","name":"Test myK9Show (${{ matrix.shard }}/6)","minutes":30},{"workflow":"CI","name":"Slow","minutes":null},{"workflow":"Batch","name":"proof","minutes":30},{"workflow":"Show day","name":"proof","minutes":200}]'
  tn() { # tn <label> <expected-substring|""> <name> <start> <end> [conclusion]
    got=$(timeout_notes "{\"statusCheckRollup\":[{\"name\":\"$3\",\"workflowName\":\"${7:-CI}\",\"conclusion\":\"${6:-CANCELLED}\",\"startedAt\":\"$4\",\"completedAt\":\"$5\",\"detailsUrl\":\"https://github.com/o/r/actions/runs/1/job/1\"}]}" "$limits")
    if [ -z "$2" ]; then
      [ -z "$got" ] || { echo "SELF-TEST FAIL [timeout-$1]: expected no note, got '$got'"; ok=1; }
    else
      case "$got" in *"$2"*) ;; *) echo "SELF-TEST FAIL [timeout-$1]: expected '$2' in '$got'"; ok=1 ;; esac
    fi
  }
  tn ran-full-limit 'Test: timed out at 30 minutes' Test 2026-10-02T20:00:00Z 2026-10-02T20:30:00Z
  tn ran-limit-plus-overhead 'timed out at 30 minutes' Test 2026-10-02T20:00:00Z 2026-10-02T20:31:10Z
  tn cancelled-early 'Test: cancelled after 4m' Test 2026-10-02T20:00:00Z 2026-10-02T20:04:00Z
  tn cancelled-early-not-timeout '' Test 2026-10-02T20:00:00Z 2026-10-02T20:04:00Z SUCCESS
  tn matrix-name 'timed out at 30 minutes' 'Test myK9Show (3/6)' 2026-10-02T20:00:00Z 2026-10-02T20:30:00Z
  tn default-limit-cancelled-early 'of its 360-minute limit' Slow 2026-10-02T20:00:00Z 2026-10-02T20:30:00Z
  tn default-limit-timeout 'timed out at 360 minutes' Slow 2026-10-02T20:00:00Z 2026-10-03T02:00:00Z
  tn unknown-job '' Mystery 2026-10-02T20:00:00Z 2026-10-02T20:30:00Z
  # Two workflows each define a job called `proof` (30 and 200 minutes).
  tn same-name-long-workflow 'proof: cancelled after 31m0s of its 200-minute limit' proof 2026-10-02T20:00:00Z 2026-10-02T20:31:00Z CANCELLED 'Show day'
  tn same-name-short-workflow 'proof: timed out at 30 minutes' proof 2026-10-02T20:00:00Z 2026-10-02T20:30:00Z CANCELLED Batch
  tn same-name-long-timeout 'proof: timed out at 200 minutes' proof 2026-10-02T20:00:00Z 2026-10-02T23:20:00Z CANCELLED 'Show day'
  tn unknown-workflow '' Test 2026-10-02T20:00:00Z 2026-10-02T20:30:00Z CANCELLED Other
  tn not-completed '' Test 2026-10-02T20:00:00Z ''
  return "$ok"
}
