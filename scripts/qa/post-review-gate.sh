#!/usr/bin/env bash
# The ONLY writer of `Review gate:` evidence comments. An agent that ran a
# review calls this with the log; an agent that did not has no log to hash.
# Format contract: line 1 is the evidence line scripts/qa/review-gate.ts
# parses; next comes the sha256 of the review log (line 2, or line 3 when a
# finished codex round records `Coverage: complete from <sha>` on line 2,
# MYK9-1603); the rest is the verdict block, fenced, so the PR carries what the
# reviewer actually said.
#
# With --withdraw it writes the MIRROR of that: an evidence line the checker
# REJECTS, so a re-review that finds defects turns a green gate red. Without it
# a second review of the same head could only add a findings comment, which
# `review-gate.ts` never reads, leaving the earlier clean attestation as the
# latest evidence for a SHA now known to be defective (Codex review of #2115,
# round 3). A withdrawal is refused unless the verdict really is one the
# checker rejects and the log really does carry findings — it can only ever
# make the gate redder.
#
# Usage: post-review-gate.sh [--withdraw] <pr> <codex|claude|agy|adversarial|none|owner> <base-sha> <head-sha> "<verdict>" <log>
# Exit:  0 posted · 2 refused (bad reviewer/verdict grammar, missing or
#        malformed owner env vars, the phone-width walk not green on a PR
#        that needs it, or — codex/claude/adversarial only — an
#        empty/incomplete log); nothing posted
#
# `owner` and `none` have no review log BY DEFINITION (owner defers scrutiny
# entirely; none asserts the paths were low-risk enough that no review ran),
# so <log> is exempt from every log-SHAPE check below for those two tiers:
# it may be missing, empty, or a plain note — it is never required to look
# like a completed review. Requiring that shape was a real hole (not merely
# an unflagged one): the only route through it was to type a sentence
# asserting "no actionable findings" from a review that never happened, and
# an honest log ("Codex unavailable, no review was run") was REFUSED. A tool
# whose own escape hatch can only be used by lying is worse than no escape
# hatch. <log> is still hashed and quoted verbatim when the caller supplies
# one (real provenance, never fabricated); codex/claude/adversarial keep
# every check as before, because those tiers DO have a log.
#
# The `adversarial` tier requires REVIEW_LENSES in the environment: the
# newline-separated NAMES of the lenses that were run, two or more. They are
# emitted as `Adversarial subagent review: <name>` body lines, which
# review-gate.ts parses, and the gate refuses adversarial evidence whose body
# names fewer than two, and the verdict's <N>
# must equal the number of distinct lenses named. When the base..head
# diff can be resolved locally and touches supabase/migrations/, one lens must
# be exactly `migration-auditor` — refused here by name, and independently
# enforced by the gate (which always has the real file list).
#
# The `owner` tier additionally requires OVERRIDE_REASON="<harness>
# unavailable — <detail>" (or "convergence stop — <detail>", the honest wording
# for a reviewer that IS available when the convergence rule says to stop the
# round) and DEFERRED_REVIEW=<ISSUE-ID> in the environment
# — checked for PRESENCE and, via review-gate.ts (the same parser that will
# judge the posted comment), for SHAPE, so `DEFERRED_REVIEW=myk9-523` or
# `OVERRIDE_REASON="I was busy"` is refused here instead of posting
# successfully and then failing the real gate. They are appended as the 2nd
# and 3rd lines of the comment body. When the base..head diff resolves
# locally, the verdict's claimed floor is also checked against the real one
# (scripts/qa/review-tier.ts --files-stdin) — the gate refuses a mismatch, so
# posting one only produces a confusing red.
#
# REVIEW_COVERAGE_FROM=<sha> (codex tier, non-withdraw only; MYK9-1603): the
# fork point-or-earlier the finished review covered. Written as `Coverage:
# complete from <sha>` on line 2 of the evidence comment so scripts/qa/
# codex-review.sh can anchor the next round on this clean head. Line 1 is
# unchanged, and every other tier ignores the variable: the line is a claim
# that a finished codex review read the range, nothing else may make it.
#
# An agent caller (CLAUDECODE etc. in the environment) is further limited to a
# `convergence stop — ` reason on a PR with no money/migration/security/ringside/
# review-tooling paths (agent-override-scope.ts), or, after three Codex/agy
# rounds, to one whose open findings the reviewer tagged all [ui] on a PR
# auto-merge would accept (agent-override-ui.ts, MYK9-3309), or, after two rounds, to one
# whose open findings the reviewer tagged all [ui], [test] or [edge] and the reason says
# are filed ("follow-ups: MYK9-1, MYK9-2"; agent-override-followup.ts, MYK9-3347); MYK9_OWNER_OVERRIDE_UNSCOPED=1
# lifts that and is for the owner alone. A withdrawal and a dry run are never scoped.
#
# POST_REVIEW_GATE_DRY_RUN=1 validates the reviewer token, the owner-tier env
# vars and the verdict-vs-tier grammar, then exits 0 WITHOUT touching the log
# or calling gh — so a contract test can probe reviewer/tier validation
# without a real review log or a live PR. It runs BEFORE the (tier-gated)
# log checks, so it proves nothing about them — a separate, non-dry-run test
# with a stub `gh` is what exercises owner/none's real posting path.
set -euo pipefail
WITHDRAW=0
if [ "${1:-}" = "--withdraw" ]; then WITHDRAW=1; shift; fi
PR="$1"; REVIEWER="$2"; BASE="$3"; HEAD="$4"; VERDICT="$5"; LOG="$6"
GH="${GH_BIN:-gh}"
HERE="$(cd "$(dirname "$0")" && pwd)"
# One definition of "clean verdict", shared with both review wrappers.
# shellcheck source=scripts/qa/review-verdict.sh
. "$HERE/review-verdict.sh"

# Line terminators, as a CLASS. Every value this script publishes verbatim into
# a comment body passes through one of these two checks, so no value can smuggle
# an extra rendered line — in particular a forged `Review gate:` line — into the
# record written by the one script whose premise is that nobody types an
# evidence line by hand.
#
# The class is CR, LF, U+2028 (LINE SEPARATOR) and U+2029 (PARAGRAPH
# SEPARATOR). CR and LF are CommonMark line endings AND JavaScript `/m`
# terminators; U+2028/U+2029 are JS `/m` terminators only (they render inline),
# but defeating the shape probe with an invisible character is still a hole.
# `\n` alone once let a bare CR through, and CR-plus-U+2028 once let U+2029
# through (fallback review of #2243, M3) — hence one named class, two callers.
has_inline_terminator() {  # CR / U+2028 / U+2029 — anything but a bare LF
  case "$1" in
    *$'\r'*|*$'\xe2\x80\xa8'*|*$'\xe2\x80\xa9'*) return 0;;
  esac
  return 1
}
has_any_terminator() {  # the above, plus LF
  case "$1" in
    *$'\n'*) return 0;;
  esac
  has_inline_terminator "$1"
}

case "$REVIEWER" in
  codex|claude|agy|adversarial|fallback|none|owner) ;;
  *) echo "post-review-gate: reviewer must be codex, claude, agy, adversarial, fallback, none or owner" >&2; exit 2;;
esac

# MYK9-1967: the evidence line is `<reviewer> reviewed <base9>..<head9>`, and
# review-gate.ts parses the range as 7-40 lowercase hex on both sides. A ref
# name (`origin/main`) was truncated to `origin/ma`, posted, and silently ignored
# by the gate, which then reported "no independent review recorded". Resolve each
# to a commit SHA here, or refuse: a ref moves, the gate pins evidence to fixed
# SHAs. A value that is already 7-40 hex passes through UNCHANGED, with no git
# lookup, so fixtures and shallow clones that lack the object still post (the
# gate re-checks the real range either way).
resolve_commit() {  # <label> <ref>; prints the SHA, or refuses the whole post
  case "$2" in
    ''|*[!0-9a-f]*) ;;
    *) if [ "${#2}" -ge 7 ] && [ "${#2}" -le 40 ]; then printf '%s\n' "$2"; return 0; fi;;
  esac
  local resolved
  if ! resolved="$(git rev-parse --verify --quiet "$2^{commit}" 2>/dev/null)" || [ -z "$resolved" ]; then
    echo "post-review-gate: $1 '$2' is not a commit sha and does not resolve to one here (git rev-parse --verify '$2^{commit}'); nothing posted" >&2
    exit 2
  fi
  printf '%s\n' "$resolved"
}
BASE="$(resolve_commit base "$BASE")" || exit 2
HEAD="$(resolve_commit head "$HEAD")" || exit 2

# The `adversarial` tier's lens attestation. Checked here, before the dry-run
# exit, so the poster and the gate agree about what an adversarial record must
# carry instead of the poster publishing a body the gate will refuse.
if [ "$REVIEWER" = "adversarial" ] || { [ "$REVIEWER" = "fallback" ] && [ "$WITHDRAW" != 1 ]; }; then
  [ -n "${REVIEW_LENSES:-}" ] || { echo "post-review-gate: adversarial tier needs REVIEW_LENSES=<one lens name per line, 2 or more>" >&2; exit 2; }
  LENS_LINES="$(printf '%s\n' "$REVIEW_LENSES" | sed -e 's/[[:space:]]*$//' -e 's/^[[:space:]]*//' | grep -v '^$' || true)"
  # Distinct names: the tier's substance is two INDEPENDENT bug-finding lenses,
  # so the same lens listed twice is one lens. The gate applies the same rule.
  LENS_COUNT="$(printf '%s\n' "$LENS_LINES" | sort -u | grep -c '.' || true)"
  if [ "${LENS_COUNT:-0}" -lt 2 ]; then
    echo "post-review-gate: adversarial tier needs at least 2 distinct lens names in REVIEW_LENSES (got ${LENS_COUNT:-0})" >&2
    exit 2
  fi
  # A lens name is published verbatim into the comment body, so it may never
  # forge another evidence line. TWO rules, because each misses what the other
  # catches: the grep sees an LF-separated entry that BEGINS "Review gate:",
  # and the terminator check sees a CR / U+2028 / U+2029 smuggled INSIDE an
  # entry, which the grep cannot — it splits on LF only. A raw CR mid-entry
  # published a second, human-visible forged evidence line at exit 0 (fallback
  # review of #2243, M2); this is the owner tier's guard, reused verbatim.
  # LF itself is the legitimate separator here, so only the inline class is
  # refused; an LF entry that forges a line is caught by the grep below.
  if has_inline_terminator "$REVIEW_LENSES"; then
    echo "post-review-gate: a REVIEW_LENSES entry may not contain a line-terminator character (CR, U+2028 or U+2029)" >&2
    exit 2
  fi
  if printf '%s\n' "$LENS_LINES" | grep -qi '^Review gate:'; then
    echo "post-review-gate: a REVIEW_LENSES entry may not begin with 'Review gate:'" >&2
    exit 2
  fi
  # The verdict's <N> is a number the CALLER typed; LENS_COUNT is what the
  # record will actually name. Unbound, "9 lenses, all findings addressed" over
  # a two-lens body went green (fallback review of #2243, M5). Refuse the
  # mismatch here so the poster and the gate — which applies the same rule in
  # adversarialBodyProblem — never disagree.
  # `case`, not sed: BSD sed (this repo's own macOS dev machine) has no `\|`
  # alternation in a BRE, so a `lens\|lenses` pattern silently matched NOTHING
  # and the check was inert — it exited 0 on a "9 lenses" verdict over a
  # two-lens body, i.e. it reported the very bug it was added to close.
  VERDICT_LOWER="$(printf '%s' "$VERDICT" | tr '[:upper:]' '[:lower:]')"
  VERDICT_LENS_COUNT=""
  case "$VERDICT_LOWER" in
    [0-9]*' lens, all findings addressed'|[0-9]*' lenses, all findings addressed'|[0-9]*' lens, all findings addressed.'|[0-9]*' lenses, all findings addressed.')
      VERDICT_LENS_COUNT="${VERDICT_LOWER%% *}"
      case "$VERDICT_LENS_COUNT" in *[!0-9]*) VERDICT_LENS_COUNT="";; esac;;
  esac
  if [ -n "$VERDICT_LENS_COUNT" ] && [ "$VERDICT_LENS_COUNT" -ne "$LENS_COUNT" ]; then
    echo "post-review-gate: verdict claims $VERDICT_LENS_COUNT lenses but REVIEW_LENSES names $LENS_COUNT distinct; nothing posted" >&2
    exit 2
  fi
  # Migration diffs need the migration-auditor lens. Resolved from git in the
  # CURRENT working tree (the poster is always run from the repo it is posting
  # about); when the SHAs are not present locally — a shallow clone, a fixture
  # — this check simply does not fire, and the gate re-checks it against the
  # PR's real file list either way, so the record can never go green without
  # the lens.
  MIGRATION_FILES="$(git diff --name-only "$BASE...$HEAD" 2>/dev/null | grep '^supabase/migrations/' || true)"
  if [ -n "$MIGRATION_FILES" ] && ! printf '%s\n' "$LENS_LINES" | grep -qx 'migration-auditor'; then
    echo "post-review-gate: this diff touches supabase/migrations/, so one REVIEW_LENSES entry must be exactly 'migration-auditor'" >&2
    exit 2
  fi
fi

# MYK9-2922: the `fallback` reviewer is a same-harness Claude review that counts
# at the independent floor ONLY for everyday paths, and only while Codex AND agy
# are both unavailable. Validated here, before the lens work above is published,
# so the poster and review-gate.ts's fallbackProblem never disagree. A
# withdrawal needs none of it: a withdrawal only ever retracts.
if [ "$REVIEWER" = "fallback" ] && [ "$WITHDRAW" != 1 ]; then
  [ -n "${FALLBACK_REASON_TEXT:-}" ] || { echo "post-review-gate: fallback tier needs FALLBACK_REASON_TEXT=\"Codex unavailable — <why>; agy unavailable — <why>\"" >&2; exit 2; }
  [ -n "${DEFERRED_REVIEW:-}" ] || { echo "post-review-gate: fallback tier needs DEFERRED_REVIEW=<ISSUE-ID> for the Codex re-review" >&2; exit 2; }
  if has_any_terminator "$FALLBACK_REASON_TEXT" || has_any_terminator "$DEFERRED_REVIEW"; then
    echo "post-review-gate: FALLBACK_REASON_TEXT and DEFERRED_REVIEW must be single lines" >&2
    exit 2
  fi
  if ! node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    "$HERE/review-gate.ts" --fallback-reason-line "Fallback reason: $FALLBACK_REASON_TEXT"; then
    echo "post-review-gate: FALLBACK_REASON_TEXT must read \"Codex unavailable — <why>; agy unavailable — <why>\" (got: \"$FALLBACK_REASON_TEXT\")" >&2
    exit 2
  fi
  if ! node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    "$HERE/review-gate.ts" --deferred-review-line "Deferred re-review: $DEFERRED_REVIEW"; then
    echo "post-review-gate: DEFERRED_REVIEW must be an issue id like MYK9-523 (got: \"$DEFERRED_REVIEW\")" >&2
    exit 2
  fi
  # --no-renames lists BOTH ends of a move, so a protected source path counts.
  FALLBACK_DIFF="$(git diff --name-only --no-renames "$BASE...$HEAD" 2>/dev/null || true)"
  if [ -z "$FALLBACK_DIFF" ]; then
    echo "post-review-gate: cannot read the diff $BASE...$HEAD here, so the fallback path check cannot run; nothing posted" >&2
    exit 2
  fi
  if [ "$(printf '%s\n' "$FALLBACK_DIFF" | node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$HERE/review-tier.ts" --files-stdin --fallback-eligible)" != "yes" ]; then
    echo "post-review-gate: this diff has a file outside the fallback allowlist (skill, command and rules-reference docs plus Playwright configs, docs/PLAYBOOK.md § 4); the fallback review does not apply, so follow the outage procedure in § 4 (wait for Codex or agy, or an owner override; the adversarial tier only clears an adversarial floor); nothing posted" >&2
    exit 2
  fi
fi

# The `owner` tier defers scrutiny rather than skipping it, so it needs a
# reason (which harness was unavailable and why) and a tracked issue to
# re-review later — without either there is no debt record and the override
# is refused. Checked before the verdict/log work below so a caller who
# forgot the env vars gets a fast, cheap failure.
if [ "$REVIEWER" = "owner" ]; then
  # One-line verdicts only: the gate reads the first line of the posted comment,
  # so a multiline verdict could pass the withdrawal/scope checks here and be
  # read as a clean override there.
  if has_any_terminator "$VERDICT"; then
    echo "post-review-gate: the owner verdict must be a single line (no line-terminator characters); nothing posted" >&2
    exit 2
  fi
  [ -n "${OVERRIDE_REASON:-}" ] || { echo "post-review-gate: owner tier needs OVERRIDE_REASON=\"<harness> unavailable — <detail>\" or \"convergence stop — <detail>\"" >&2; exit 2; }
  [ -n "${DEFERRED_REVIEW:-}" ] || { echo "post-review-gate: owner tier needs DEFERRED_REVIEW=<ISSUE-ID>" >&2; exit 2; }
  # Reject any LINE-TERMINATOR character BEFORE the shape probe below. The
  # probe's regexes (review-gate.ts's OVERRIDE_REASON/DEFERRED_REVIEW) are
  # `m`-flagged because the GATE side legitimately needs to find the line
  # within a multi-line PR comment body read back from GitHub — but that
  # same `m` means the PROBE asks "does some line of this value match", not
  # "is this value one well-formed line". A caller could then smuggle a
  # second line — including a forged `Review gate: ...` line — straight
  # into the published comment. It cannot fool the checker (parseGateComments
  # only ever reads line 1), but it is a human-visible forgery from the one
  # script whose whole premise is that nobody types an evidence line by
  # hand. Checked here, on the RAW env values, not the gate's regexes, so
  # the gate's own multi-line search over real GitHub bodies is untouched.
  #
  # The class itself lives in has_any_terminator above (CR, LF, U+2028,
  # U+2029) — it has been widened twice by review, which is exactly why it is
  # one named function now rather than two hand-copied `case` patterns.
  if has_any_terminator "$OVERRIDE_REASON"; then
    echo "post-review-gate: OVERRIDE_REASON must be a single line (no line-terminator characters)" >&2
    exit 2
  fi
  if has_any_terminator "$DEFERRED_REVIEW"; then
    echo "post-review-gate: DEFERRED_REVIEW must be a single line (no line-terminator characters)" >&2
    exit 2
  fi
  # Presence alone reopens the same disagreement --reviewer just closed for
  # verdicts: "I was busy" and "myk9-523" are both non-empty and would post
  # successfully, then fail the real gate (overrideAccepted's OVERRIDE_REASON
  # / DEFERRED_REVIEW regexes in review-gate.ts). Ask that parser, not a copy.
  if ! node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    "$HERE/review-gate.ts" --override-reason-line "Override reason: $OVERRIDE_REASON"; then
    echo "post-review-gate: OVERRIDE_REASON must read \"<harness> unavailable — <detail>\" or \"convergence stop — <detail>\" (got: \"$OVERRIDE_REASON\")" >&2
    exit 2
  fi
  if ! node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    "$HERE/review-gate.ts" --deferred-review-line "Deferred re-review: $DEFERRED_REVIEW"; then
    echo "post-review-gate: DEFERRED_REVIEW must be an issue id like MYK9-523 (uppercase prefix; got: \"$DEFERRED_REVIEW\")" >&2
    exit 2
  fi
  # The claimed floor, checked against the REAL one — the same check
  # evaluateReviewGate runs after the comment is posted. Until now the poster
  # published a claim the gate would then refuse, which is precisely the
  # poster/judge disagreement `--reviewer` closed for verdicts and the two
  # shape probes closed for the body lines (fallback review of #2243, S-c; the
  # file's own comments claimed the two sides already agreed here). Resolved
  # from git in the CURRENT working tree, exactly like the migration-lens check
  # above: when the SHAs are not present locally — a shallow clone, a fixture —
  # it does not fire, and the gate re-checks it against the PR's real file list
  # either way, so the record can never go green on a misstated floor.
  OWNER_DIFF="$(git diff --name-only "$BASE...$HEAD" 2>/dev/null || true)"
  # Agent callers (Claude Code / Codex shells) may override only a convergence
  # stop on an everyday PR (Richard, 2026-12-10), or a UI-only one after three
  # rounds (Richard, 2026-12-20, MYK9-3309). Anything else needs the owner
  # typing it himself, so he sets MYK9_OWNER_OVERRIDE_UNSCOPED=1; an agent never does.
  # If the PR's file list cannot be read the scope cannot be checked, so an agent is refused.
  if [ "$WITHDRAW" != 1 ] && [ "${POST_REVIEW_GATE_DRY_RUN:-}" != "1" ] \
    && { [ -n "${CLAUDECODE:-}" ] || [ -n "${CLAUDE_CODE_ENTRYPOINT:-}" ] || [ -n "${CODEX_SANDBOX:-}" ] || [ -n "${CODEX_CI:-}" ]; } \
    && [ "${MYK9_OWNER_OVERRIDE_UNSCOPED:-}" != "1" ]; then
    # Scope is judged on the PR's own file list (GitHub), which carries both
    # sides of a rename and the real base, plus the local diff as a second view.
    # A failed or partial listing (pagination dying midway) counts as unreadable.
    # One TSV line per file (filename, previous filename or empty), so the lines can be
    # counted against the count GitHub declares: the listing endpoint caps at 3000 files
    # and a dropped page would otherwise read as a smaller, everyday-looking PR.
    PR_ROWS="$("$GH" api --paginate "repos/{owner}/{repo}/pulls/$PR/files?per_page=100" --jq '.[] | [.filename, (.previous_filename // "")] | @tsv' 2>/dev/null)" || PR_ROWS=""
    PR_DECLARED="$("$GH" api "repos/{owner}/{repo}/pulls/$PR" --jq '.changed_files' 2>/dev/null)" || PR_DECLARED=""
    PR_FILES="$(printf '%s\n' "$PR_ROWS" | tr '\t' '\n' | sed '/^$/d')"
    SCOPE_FILES="$(printf '%s\n%s\n' "$PR_FILES" "$(git diff --name-status -M "$BASE...$HEAD" 2>/dev/null | cut -f2- | tr '\t' '\n')" | sed '/^$/d' | sort -u)"
    if [ -z "$PR_ROWS" ]; then
      echo "post-review-gate: agent override refused: could not read the PR's file list to check its scope; nothing posted" >&2
      exit 2
    fi
    PR_LISTED="$(printf '%s\n' "$PR_ROWS" | sed -n '$=')"
    if [ "$PR_LISTED" != "$PR_DECLARED" ]; then
      echo "post-review-gate: agent override refused: GitHub lists ${PR_LISTED:-0} PR files but declares ${PR_DECLARED:-unknown}; the file list is incomplete, so the scope cannot be checked; nothing posted" >&2
      exit 2
    fi
    # Second route (MYK9-3309): after three Codex/agy rounds, a convergence stop
    # whose open findings the reviewer tagged all [ui], on a PR auto-merge would accept.
    if ! printf '%s\n' "$SCOPE_FILES" | node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$HERE/agent-override-scope.ts" "$OVERRIDE_REASON"; then
      if printf '%s\n' "$SCOPE_FILES" | node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$HERE/agent-override-ui.ts" "$PR" "$HEAD" "$OVERRIDE_REASON"; then
        echo "post-review-gate: agent override allowed on the UI-only route (every open finding tagged [ui] after 3+ rounds)"
      elif printf '%s\n' "$SCOPE_FILES" | node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$HERE/agent-override-followup.ts" "$PR" "$HEAD" "$OVERRIDE_REASON" "${DEFERRED_REVIEW:-}"; then
        echo "post-review-gate: agent override allowed on the follow-up route (every open finding tagged [ui], [test] or [edge] and filed, after 2+ rounds)"
      else
        echo "post-review-gate: agent override refused (see above); the owner must type it himself; nothing posted" >&2
        exit 2
      fi
    fi
  fi
  if [ -n "$OWNER_DIFF" ]; then
    CLAIMED_FLOOR="$(printf '%s' "$VERDICT" | tr '[:upper:]' '[:lower:]' | sed -n 's/^override, floor was \([a-z][a-z]*\)\.\{0,1\}$/\1/p')"
    REAL_FLOOR="$(printf '%s\n' "$OWNER_DIFF" | node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$HERE/review-tier.ts" --files-stdin --base "$BASE" --head "$HEAD")"
    if [ -n "$CLAIMED_FLOOR" ] && [ "$CLAIMED_FLOOR" != "$REAL_FLOOR" ]; then
      echo "post-review-gate: override claims floor was $CLAIMED_FLOOR, but the real floor for $BASE...$HEAD is $REAL_FLOOR; nothing posted" >&2
      exit 2
    fi
  fi
fi

# ONE grammar: ask the parser that will judge the comment, never a copied
# regex. `--reviewer` binds the check to THIS reviewer's own tier grammar so
# a codex/independent line wearing an owner/adversarial verdict phrase is
# refused here instead of being posted and then refused by the real gate.
VERDICT_ACCEPTED=0
if node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  "$HERE/review-gate.ts" --reviewer "$REVIEWER" --verdict "$VERDICT"; then
  VERDICT_ACCEPTED=1
fi

if [ "${POST_REVIEW_GATE_DRY_RUN:-}" = "1" ]; then
  if [ "$WITHDRAW" = 1 ]; then
    if [ "$VERDICT_ACCEPTED" = 1 ]; then
      echo "post-review-gate: [dry run] '$VERDICT' is a CLEAN verdict, so it cannot withdraw anything; nothing posted" >&2
      exit 2
    fi
  elif [ "$VERDICT_ACCEPTED" != 1 ]; then
    echo "post-review-gate: [dry run] verdict '$VERDICT' is outside the '$REVIEWER' tier grammar; nothing posted" >&2
    exit 2
  fi
  echo "post-review-gate: [dry run] '$VERDICT' accepted for reviewer '$REVIEWER'; nothing posted"
  exit 0
fi

if [ "$WITHDRAW" = 1 ]; then
  if [ "$VERDICT_ACCEPTED" = 1 ]; then
    echo "post-review-gate: '$VERDICT' is a CLEAN verdict, so it cannot withdraw anything; nothing posted" >&2
    exit 2
  fi
elif [ "$VERDICT_ACCEPTED" != 1 ]; then
  echo "post-review-gate: verdict '$VERDICT' is outside the gate grammar (review-gate.ts verdictAccepted); nothing posted" >&2
  exit 2
fi
# codex/claude/adversarial reviewers DO have a log; owner and none never do
# by definition (see the header comment). Every log-SHAPE check below is
# gated on HAS_REVIEW_LOG so it applies only where a log is meaningful —
# skipping it for owner/none is not a loophole, it is the fix: before this,
# the only way to satisfy these shape checks with no real review was to
# WRITE a false "no actionable findings" sentence, which the checks then
# happily hashed and published as provenance. An honest "no review ran"
# note was refused. Nothing here relaxes codex/claude/adversarial.
case "$REVIEWER" in
  owner|none) HAS_REVIEW_LOG=0 ;;
  *) HAS_REVIEW_LOG=1 ;;
esac

# A withdrawal is an ASSERTION OF FINDINGS, not a clean post, whatever the
# tier — the log-optional exemption above is for the "no review ran" case,
# which only ever applies to a CLEAN owner/none post. Gating the log
# requirement on HAS_REVIEW_LOG alone let `--withdraw none/owner ... /dev/null`
# post an evidence-free withdrawal: any trusted COLLABORATOR could red-flag a
# head nothing objected to, with no log at all (round 2 finding — proven with
# a real end-to-end run: a genuine review posted, then withdrawn by a
# different trusted author with zero evidence). REQUIRES_LOG folds WITHDRAW
# back in so a withdrawal always needs a log to hash and check for [P*]
# bullets, regardless of reviewer tier.
REQUIRES_LOG="$HAS_REVIEW_LOG"
[ "$WITHDRAW" = 1 ] && REQUIRES_LOG=1

if [ "$REQUIRES_LOG" = 1 ] && [ ! -s "$LOG" ]; then
  echo "post-review-gate: log '$LOG' is empty or missing; nothing posted" >&2
  exit 2
fi

LOG_SUPPLIED=0
if [ -s "$LOG" ] 2>/dev/null; then
  LOG_SUPPLIED=1
  HASH="$(shasum -a 256 "$LOG" | cut -d' ' -f1)"
  # Codex logs carry a `codex` marker line before the verdict; `claude -p`
  # output has no marker, so the whole log is the verdict. Never a `tail`: a
  # long clean Claude review would lose its opening contract sentence and be
  # refused (Codex review of #2110, round 9).
  # MYK9-2368: only a codex log has the marker; a claude or agy log is read
  # whole, so a bare "codex" line in its prose cannot cut the verdict short.
  VERDICT_BLOCK=""
  [ "$REVIEWER" = "codex" ] && VERDICT_BLOCK="$(review_last_block "$LOG")"
  [ -n "$VERDICT_BLOCK" ] || VERDICT_BLOCK="$(cat "$LOG")"
else
  # Only reachable for owner/none on a NON-WITHDRAW post: REQUIRES_LOG folds
  # WITHDRAW in above, so a withdrawal (any tier) already exited on an
  # empty/missing log before we get here — this branch is a CLEAN owner/none
  # post with no log supplied. No fabricated "clean review" text — say
  # plainly that there is no log, because for that case there isn't one.
  HASH="n/a"
  VERDICT_BLOCK="(no review log — $REVIEWER tier)"
fi

# The log must SUPPORT the verdict. The poster is reachable without the Codex
# wrapper (the Claude path calls it directly), so it re-checks what the wrapper
# checks: an interrupted or incomplete review is never evidence, and "no
# findings" needs a clean sentence in the log, not just a caller's say-so.
#
# Completeness gates ATTESTATIONS only. A review that found a defect and then
# hit a blocker has still found a defect, and refusing its withdrawal would
# leave an earlier clean attestation standing over a head now known to be
# broken — the completeness rule protecting the very state it exists to
# prevent (Codex review of #2115, round 4). A withdrawal still has to carry
# [P*] bullets, which is checked below.
if [ "$HAS_REVIEW_LOG" = 1 ] && [ "$WITHDRAW" != 1 ] &&
  { grep -Eq "^(ERROR: You've hit your usage limit|Review was interrupted)" "$LOG" ||
    review_text_imatches '\bunable to complete the review\b|\breview (did not run|was interrupted)\b' "$VERDICT_BLOCK"; }; then
  echo "post-review-gate: log does not support any verdict (review did not complete); nothing posted" >&2
  exit 2
fi
if [ "$WITHDRAW" = 1 ]; then
  # A withdrawal is the mirror image: it must be backed by a log that really
  # does carry findings, so "withdraw" cannot be used to red-flag a head
  # nothing objected to. Gated on WITHDRAW alone (not HAS_REVIEW_LOG) so this
  # is true for EVERY reviewer token, including owner/none — REQUIRES_LOG
  # above already guaranteed a non-empty $LOG by the time we get here.
  if ! review_has_findings "$VERDICT_BLOCK"; then
    echo "post-review-gate: log does not support withdrawing '$VERDICT' (it carries no [P*] bullets); nothing posted" >&2
    exit 2
  fi
fi
# Both accepted verdicts describe a CLEAN final log: "N findings, all
# addressed" means the reviewer was re-run on the fixed head and that re-run
# came back clean, so the log it is posted with must pass the same checks
# (Codex review of #2110, round 8). No verdict form skips them.
# Gated on LOG_SUPPLIED, not HAS_REVIEW_LOG: owner/none never NEED a log, but
# when one is supplied it is hashed and quoted into the comment as provenance,
# and a clean verdict published directly above a quoted `[P1] ...` bullet is a
# record that asserts more than what happened (final whole-branch review, F8).
# This does NOT reintroduce the inverted property it replaced: the log stays
# OPTIONAL for owner/none, and an honest log that carries no findings bullets
# ("Codex unavailable, no review was run") is still accepted — only a
# findings-laden log under a clean verdict is refused.
if [ "$LOG_SUPPLIED" = 1 ] && [ "$WITHDRAW" != 1 ]; then
  if review_has_findings "$VERDICT_BLOCK"; then
    echo "post-review-gate: log does not support '$VERDICT' (it still carries [P*] bullets); nothing posted" >&2
    exit 2
  fi
fi
if [ "$HAS_REVIEW_LOG" = 1 ] && [ "$WITHDRAW" != 1 ]; then
  # agy prints no marker line and exits 0 when cut off, so its completion is a
  # positive signal: the wrapper's prompt makes the last line END OF REVIEW, and
  # a clean post for a log without it is refused (MYK9-2326).
  if [ "$REVIEWER" = "agy" ] &&
    [ "$(awk 'NF{l=$0} END{sub(/[[:space:]]+$/, "", l); print l}' "$LOG")" != "END OF REVIEW" ]; then
    echo "post-review-gate: agy log does not end with the line END OF REVIEW (cut off or incomplete); nothing posted" >&2
    exit 2
  fi
  # Not free text: both review wrappers instruct the reviewer to open a clean
  # verdict with the CONTRACT sentence "No actionable <findings> ..." and
  # nothing else counts. "No findings yet; only the workflow file has been
  # inspected" is a clean-looking sentence about an incomplete review, and any
  # regex that guesses at completeness from prose will be fooled by the next
  # phrasing (Codex review of #2110, round 7). The sentence rule itself lives in
  # review-verdict.sh — the same one codex-review.sh and claude-review.sh apply.
  if ! review_verdict_is_clean "$VERDICT_BLOCK"; then
    echo "post-review-gate: log does not support '$VERDICT' (first paragraph lacks the contract sentence 'No actionable ...'); nothing posted" >&2
    exit 2
  fi
fi
if [ "$REVIEWER" = "adversarial" ] || { [ "$REVIEWER" = "fallback" ] && [ "$WITHDRAW" != 1 ]; }; then
  # Adversarial tier: the lens attestation lines come first, ahead of the log
  # hash — the tier's whole claim is WHICH lenses looked, and review-gate.ts's
  # adversarialBodyProblem refuses the evidence when fewer than two are named
  # (or when a migration diff's lenses omit migration-auditor).
  LENS_BLOCK="$(printf '%s\n' "$LENS_LINES" | sed 's/^/Adversarial subagent review: /')"
  # MYK9-2922: the fallback reviewer adds its reason and deferred-review lines
  # between the verdict and the lenses, the same position the owner tier uses.
  # Prepended to LENS_BLOCK (never a separate trailing-newline variable: command
  # substitution strips trailing newlines and glued the first lens onto the
  # deferred issue id).
  if [ "$REVIEWER" = "fallback" ]; then
    LENS_BLOCK="$(printf 'Fallback reason: %s\nDeferred re-review: %s\n%s' "$FALLBACK_REASON_TEXT" "$DEFERRED_REVIEW" "$LENS_BLOCK")"
  fi
  BODY="$(printf 'Review gate: %s reviewed %s..%s — %s\n%s\nlog sha256: %s\n\n<details><summary>%s verdict</summary>\n\n```text\n%s\n```\n\n</details>\n' \
    "$REVIEWER" "${BASE:0:9}" "${HEAD:0:9}" "$VERDICT" "$LENS_BLOCK" "$HASH" "$REVIEWER" "$VERDICT_BLOCK")"
  # The gate counts lens lines ANYWHERE in the body, quoted log included, so a
  # log that summarises a lens under the attestation prefix changes the count
  # (#3613 posted at exit 0, then went red: "claims 2 lenses but names 4").
  # Ask the gate's own parser about the finished body, never a copied regex.
  # Clean posts only: the gate rejects a withdrawal's verdict before counting
  # lenses, and a withdrawal must always be able to retract a clean record.
  if [ "$WITHDRAW" != 1 ]; then
    BODY_LENS_COUNT="$(printf '%s' "$BODY" | node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
      "$HERE/review-gate.ts" --adversarial-lens-count)" || {
      echo "post-review-gate: the lens-count probe (review-gate.ts --adversarial-lens-count) failed; nothing posted" >&2
      exit 2
    }
    if [ "$BODY_LENS_COUNT" != "$LENS_COUNT" ]; then
      echo "post-review-gate: the gate would count $BODY_LENS_COUNT distinct lenses in the posted body, but REVIEW_LENSES names $LENS_COUNT; a log line starting 'Adversarial subagent review:' counts as a lens (reword it), and lens names differing only by Unicode spaces count once; nothing posted" >&2
      exit 2
    fi
  fi
elif [ "$REVIEWER" = "owner" ]; then
  # Owner tier: Override reason and Deferred re-review are the 2nd and 3rd
  # lines, ahead of the log hash — overrideAccepted (review-gate.ts) matches
  # them anywhere in the body via `m`, but the brief fixes their position so
  # the override's own contract reads first, before the log provenance line.
  BODY="$(printf 'Review gate: %s reviewed %s..%s — %s\nOverride reason: %s\nDeferred re-review: %s\nlog sha256: %s\n\n<details><summary>%s verdict</summary>\n\n```text\n%s\n```\n\n</details>\n' \
    "$REVIEWER" "${BASE:0:9}" "${HEAD:0:9}" "$VERDICT" "$OVERRIDE_REASON" "$DEFERRED_REVIEW" "$HASH" "$REVIEWER" "$VERDICT_BLOCK")"
else
  COVERAGE_LINE=""
  if { [ "$REVIEWER" = "codex" ] || [ "$REVIEWER" = "agy" ]; } && [ "$WITHDRAW" != 1 ] && [ -n "${REVIEW_COVERAGE_FROM:-}" ]; then
    case "$REVIEW_COVERAGE_FROM" in
      *[!0-9a-f]*) echo "post-review-gate: REVIEW_COVERAGE_FROM must be a hex commit sha; nothing posted" >&2; exit 2;;
    esac
    [ "${#REVIEW_COVERAGE_FROM}" -ge 7 ] && [ "${#REVIEW_COVERAGE_FROM}" -le 40 ] || { echo "post-review-gate: REVIEW_COVERAGE_FROM must be 7-40 hex characters; nothing posted" >&2; exit 2; }
    COVERAGE_LINE="Coverage: complete from ${REVIEW_COVERAGE_FROM}
"
  fi
  BODY="$(printf 'Review gate: %s reviewed %s..%s — %s\n%slog sha256: %s\n\n<details><summary>%s verdict</summary>\n\n```text\n%s\n```\n\n</details>\n' \
    "$REVIEWER" "${BASE:0:9}" "${HEAD:0:9}" "$VERDICT" "$COVERAGE_LINE" "$HASH" "$REVIEWER" "$VERDICT_BLOCK")"
fi
# MYK9-1787: a clean post says this head is ready to merge, so the phone-width
# walk (scripts/qa/phone-walk.ts) must be green on it first. Enforced HERE, in
# the only writer of evidence, because every tier and every re-post after a fix
# push ends at this line; a step in a skill can be skipped. A withdrawal is
# never blocked. Exit 3 (the run has not finished) is waited out for up to
# PHONE_WALK_WAIT_SECONDS (default 1200), so a finished review is not thrown
# away over a few minutes of CI. PHONE_WALK_BIN replaces the command (tests);
# with GH_BIN stubbed and no PHONE_WALK_BIN the check is skipped, because the
# real command would ask the real GitHub about a fixture PR.
if [ "$WITHDRAW" != 1 ] && { [ -n "${PHONE_WALK_BIN:-}" ] || [ -z "${GH_BIN:-}" ]; }; then
  WALK_WAIT="${PHONE_WALK_WAIT_SECONDS:-1200}"
  WALK_WAITED=0
  while :; do
    WALK_CODE=0
    if [ -n "${PHONE_WALK_BIN:-}" ]; then
      "$PHONE_WALK_BIN" --pr "$PR" >&2 || WALK_CODE=$?
    else
      node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
        "$HERE/phone-walk.ts" --pr "$PR" >&2 || WALK_CODE=$?
    fi
    if [ "$WALK_CODE" != 3 ] || [ "$WALK_WAITED" -ge "$WALK_WAIT" ]; then break; fi
    sleep 30
    WALK_WAITED=$((WALK_WAITED + 30))
  done
  if [ "$WALK_CODE" != 0 ]; then
    echo "post-review-gate: the phone-width walk is not green on this head (qa:phone-walk --pr $PR exited $WALK_CODE: 1 failed, 2 could not decide, 3 not finished); nothing posted" >&2
    exit 2
  fi
fi
"$GH" pr comment "$PR" --body "$BODY"
echo "post-review-gate: posted '$VERDICT' for ${HEAD:0:9} on #$PR (log sha256 ${HASH:0:12})"
