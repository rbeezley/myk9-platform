---
name: ship-pr
description: Use when shipping or merging an existing PR/branch through review-comment fixes, the independent review gate, squash-merge, and cleanup. Triggers on "ship this PR", "merge the PR", "ship this branch", "address review and merge", or /ship-pr.
---

# Ship PR

> **Until the owner switches the gate to agy (MYK9-2392): Codex, not agy, is the `independent` gate for Claude-authored work.** Wherever this file says agy, read Codex: run `CODEX_REVIEW_LOG="$PWD/.logs/codex-review-$(git rev-parse HEAD).log" pnpm qa:codex-review --post > .logs/codex-review.log 2>&1; echo "EXIT=$?"` in place of `pnpm qa:agy-review --post`, read `.logs/codex-review.log` for the verdict, record `Codex rounds: M`, and if Codex is genuinely unavailable, follow the one outage order: try agy; if agy is also unavailable, a `fallback` review when the diff is eligible (below); otherwise wait or an owner override the maintainer authorizes. Delete this note when MYK9-2392 switches the gate.

Use when a feature branch is ready to ship — whether it has an open PR or not. Bundles simplify → commit → PR creation (if needed) → review-comment fixes → risk-appropriate review gate (optional for bounded low-risk changes) → squash-merge → close-out → worktree cleanup, in that order.

This file is shared by Claude Code and Codex (`.agents/skills/ship-pr` is a symlink to it). Where the two harnesses differ, both paths are spelled out. "The instruction file" means `CLAUDE.md` for Claude Code and `AGENTS.md` for Codex.

In a cloud checkout (or to resume a run another session started), follow [`docs/operations/cloud-agent-workflow.md`](../../../docs/operations/cloud-agent-workflow.md): `scripts/cloud/setup.sh`, `pnpm cloud:preflight --role=<role>`, the `claude/`/`codex/` branch prefix, and the PR handoff ledger (`scripts/cloud/handoff-cli.ts read --pr=<n>`). On the Mac nothing in it is required.

## Trigger Phrases

- "ship this PR", "merge the PR", "ship this branch"
- "address review and merge", "fix review comments"
- `/ship-pr`

## Authorization

An explicit `/ship-pr`, "ship this branch," or "create a PR" request authorizes the GitHub operations required to open the PR:

- push the current feature branch;
- create the pull request;
- apply the `codex` and `codex-automation` labels when available; and
- update the PR description as part of the shipping workflow.

Do not ask for confirmation again before these steps. Merging, enabling auto-merge, closing a PR, or deploying a shared system requires separate explicit authorization unless the user explicitly requested merge or shipping through completion, or [`docs/agents/standing-approvals.md`](../../../docs/agents/standing-approvals.md) covers it: while it says `status: ACTIVE` (read it fresh) and `pnpm qa:prelaunch-tripwire --merge --pr <n>` exits 0 right before the merge (exit 4: the PR adds a migration; hold it unless checks and review gate are green, then `--accept-migration-hold` applies, owner 2026-12-18), Step 5's immediate merge command needs no go-ahead. Standing approvals never cover a bare `gh pr merge --auto`: GitHub would merge later, after the tripwire's answer is stale. The one auto-merge they do cover is the guarded `pnpm qa:auto-merge --pr <n>` for everyday PRs (standing-approvals.md § Auto-merge). If the check watcher times out, stop and wait instead of arming it. Anything that needs the owner goes to Linear (`needs:decision` / `needs:operator`), not a chat question.

## Workflow

### Step 0: Establish Context

```bash
git branch --show-current
gh pr view --json number,title,url,reviewDecision,state 2>/dev/null || echo "NO_PR"
```

Note the branch name, the MAIN REPO path (needed for the merge step: `MAIN="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"`, the first `git worktree list --porcelain` entry, on the Mac and in a cloud checkout alike) and the worktree path: `.claude/worktrees/<name>` for Claude Code, `.codex/worktrees/<name>` for Codex.

**Branch check:** Never run on `main`. If the current branch is `main`, stop and tell the user.

**In-flight check:** `pnpm qa:inflight` — exit 1 means an open PR, another worktree, or a recent unmerged branch already touches what this branch changes. Local branches older than 3 days are inventory-only, counted in the output, and can be expanded with `--verbose`; exit 2 means it could not decide (no paths, or `gh`/git failed) and is not a pass. Do not open a second PR on it; coordinate first (see `/commit` Step 0).

---

### If NO PR exists → Steps A–C first

#### Step A: Simplify

If the `/simplify` skill is available, invoke it against all uncommitted changes, wait for it to finish, and apply the proposals you agree with. If it is not available, read the diff once for dead code, duplicated helpers and leftover debug output, and fix those by hand. If any edits land, re-run typecheck and lint before continuing.

#### Step B: Commit

Invoke `/commit` — it handles staging, validation level, scoped tests, commit message, and push. The explicit ship-pr request already authorizes the branch push; do not ask for another confirmation before invoking it.

#### Step C: Open PR

Create the PR directly under the authorization above; do not pause for a second confirmation before the GitHub write. End the body with the attribution line the instruction file prescribes for your harness. Run `pnpm qa:review-tier --base origin/main` first: at the `adversarial` or `independent` floor add `--draft` to the command below, so review-round pushes start no CI (Step 4, "Run CI once"). Not for a cloud-lane PR, which `orchestrate`'s `references/linear-issue-run.md` opens ready.

```bash
gh pr create --title "<conventional-commit-style title>" --body "$(cat <<'EOF'
## Summary
- <bullet per logical change>

## Test Plan
- [ ] pnpm typecheck passes
- [ ] pnpm lint passes
- [ ] related tests pass

## Review gate
- [ ] Independent review (Step 4) completed against the final head SHA
EOF
)"

PR_NUMBER=$(gh pr view --json number -q '.number')
```

Then continue to **Step 4**.

---

### If PR already exists → Steps 1–3 first

#### Step 1: Read Review Comments

```bash
gh pr view <number> --comments
```

Read ALL comments. Group: (a) blocking issues, (b) nits, (c) resolved/praise — skip (c).

If no unresolved comments, skip to Step 3 (verify).

#### Step 2: Apply Fixes

Work through blocking issues first, then nits:

- Read each file before editing
- Minimal change — no surrounding refactors

#### Step 3: Verify

Use the validation ladder from `/commit` (micro / low-risk / high-risk) to choose the checks, then fix failures — max 5 iterations, stop and report if still failing.

After fixes, invoke `/commit` to push.

---

### Step 3a: Ask what tier this change needs — BEFORE the review gate

```bash
pnpm qa:review-tier --base origin/main
```

The printed `review:` says whether evidence is required. To evaluate a
dependency-only PR, include its existing label: `pnpm qa:review-tier --base
origin/main --label dependencies`. CI remains mandatory even when review is
optional; reviewers are welcome whenever useful. The printed `tier:` remains
the floor when the optional route does not apply.
`scripts/qa/post-review-gate.sh` is the only writer of `Review gate:`
comments for every tier — never type an evidence line by hand.

A change to `scripts/qa/code-quality-ratchet.baseline.json` or
`scripts/qa/em-dash-ratchet.baseline.json` that only lowers counts or removes entries does
not raise the floor by itself (MYK9-1932; it falls to `adversarial`). The gate reads both
file versions by SHA and fails closed (fetch error, added or deleted file, raised count,
added key, changed non-count value). Any other baseline file, and any other guardrail file
in the same PR, stays `independent`; `qa:review-tier` prints `exempt from guardrail floor:`
for exempt files. There is no comment-only exemption.

- **`review: optional (...)`** — no synthetic attestation is needed; the gate
  passes without review evidence while the diff stays eligible. A newly added
  independent-risk path, an edit to an existing test file, a `package.json`
  change outside the dependency fields, or removal of the `dependencies` label
  restores the review requirement. A voluntary review can still use the normal process.
- **`none`** — no review log required (`/dev/null` is fine):
  `bash scripts/qa/post-review-gate.sh $PR_NUMBER none <base-sha> <head-sha> "low-risk paths, CI green" /dev/null`
- **`adversarial`** — run at least 2 subagent reviews with distinct
  bug-finding lenses (a migration path makes one lens `migration-auditor`
  and requires `src/test/database/` green), each prompt carrying the output
  of `bash scripts/qa/review-contract.sh` (the same contract agy gets; an
  `[unlikely P3]` or `[earlier-round P2|P3]` bullet never blocks, a P0/P1
  always does), fix every finding, save the combined log, then post:
  `REVIEW_LENSES=$'<lens one>\n<lens two>' bash scripts/qa/post-review-gate.sh $PR_NUMBER adversarial <base-sha> <head-sha> "<N> lenses, all findings addressed" <log>`
  `<N>` must be 2 or more — the checker refuses `0`, `1`, and zero-padded counts
  — and it must EQUAL the number of distinct lens names in `REVIEW_LENSES`,
  refused in both directions by the poster and again by the gate.
  `REVIEW_LENSES` (one lens NAME per line, 2 or more) is required: it becomes
  one `Adversarial subagent review: <name>` body line per lens, and the gate
  refuses adversarial evidence whose body names fewer than two — or, on a
  migration diff, whose lenses do not include `migration-auditor` exactly.
- **`independent`** — the cross-harness gate in Step 4 below, unchanged.
- **owner override** (harness genuinely unavailable) — claim the SAME floor
  `pnpm qa:review-tier` just printed (`override, floor was independent` or
  `override, floor was adversarial`; a mismatched claim is refused), set
  `OVERRIDE_REASON="<harness> unavailable — <detail>"` (or `"convergence stop —
<detail>"` when the reviewer IS reachable and the convergence rule says to
  stop the round; never write "unavailable" for that) and
  `DEFERRED_REVIEW=<ISSUE-ID>` (uppercase prefix, e.g. `MYK9-523`) in the
  environment, then run `post-review-gate.sh ... owner ...` — see
  `docs/PLAYBOOK.md` § 4. No review log required, but a withdrawal at any
  tier always needs a log carrying `[P*]` bullets.

### Step 3b: Phone-width walk — enforced by the poster, on ringside and check-in desk PRs

```bash
pnpm qa:phone-walk --pr $PR_NUMBER
```

`scripts/qa/phone-walk.ts` holds the declared path list. When the diff touches one,
the walk (`ringsidePhoneWalk.spec.ts`, the `Phone-width ringside walk` step of the `proof` job
of "Isolated scoring and paperwork verification") must be green on the PR head before a clean `Review gate:`
line exists for it. The verdict is that step's own conclusion, so an unrelated spec failing in
the same job does not hold the gate (do not re-run the job for it); a failing walk does. That
workflow is not a required check, so nothing else stops a red
walk from merging.

You do not have to remember this step: `scripts/qa/post-review-gate.sh` runs the
command itself before every clean post, for every tier (`none`, `adversarial`,
`independent`, `owner`) and on every new head, including a re-post after a fix push or
a merge of `origin/main`. It waits up to 20 minutes while the walk is unfinished
(`PHONE_WALK_WAIT_SECONDS`), then refuses with exit 2 and posts nothing unless the
walk exits 0. A withdrawal is never blocked. Run the command by hand to see where the
walk stands, and before a long review when you would rather know early.

| Exit | Means                         | Do                                                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | not required, or green        | Nothing; the poster posts.                                                                                                                                                                                                                                                                             |
| 1    | the walk failed               | Download the `isolated-batch3-proof` artifact, read the screenshots and trace, fix, push, start Step 3 again.                                                                                                                                                                                          |
| 2    | could not decide (not a pass) | Fix what the message names: move the path list with the code (same PR), restore the walk spec or workflow step, push so the PR head is local HEAD, or retry once git/`gh` work.                                                                                                                        |
| 3    | not finished (not a verdict)  | The poster waits up to 20 minutes, then refuses (exit 2). The review was not lost: once the walk is green, repeat the same head's Step 3a poster invocation with its original arguments and environment (an independent review's log is the wrapper's saved `.logs/<reviewer>-review-<head-sha>.log`). |

### Step 4: Independent Review Gate — BEFORE merge

The gate is a review by the **other** harness. A subagent of your own harness is never a substitute, except the `fallback` case below (see `docs/PLAYBOOK.md` § 4 — that substitution is a recorded lapse). The review must finish, and its findings must be acted on, before Step 5. A review that finishes after the merge is an audit, not a gate: on 2026-09-05 PR #2040 merged while its review was still running and both findings shipped to `main`.

```bash
PR_NUMBER=$(gh pr view --json number -q '.number')
```

**Never type an evidence comment by hand.** `scripts/qa/post-review-gate.sh` is the only writer of `Review gate:` comments; both wrappers call it for you. A hand-typed line attests to a review nobody can check — the poster hashes the log it posts and refuses a log that does not carry the reviewer's clean contract sentence.

**Pre-pass (`independent` tier only).** Before the first agy run, dispatch one read-only `sonnet` sub-agent (one Mac heavy job against the orchestrate cap) with `git diff origin/main...HEAD`, told to find defects and never to approve, answering as `- [P<n>] file:line finding` bullets. Fix every finding you agree with and commit, so agy reviews a second draft. It posts nothing and is not gate evidence. Record `pre-pass: N findings fixed` in the PR body, and `Agy rounds: M` once the gate is green.

**Reviewer order for Claude-authored work (MYK9-2392 and MYK9-2922): Codex first** (`pnpm qa:codex-review --post`, PLAYBOOK § 4 note); **agy when Codex is genuinely unavailable**; then, if both failed and the diff passes `fallbackEligible`, a Claude `fallback` review (see "If the reviewer is genuinely unavailable" below); otherwise the `owner` override. **Author is Claude Code → agy reviews** once the owner switches the gate. Run the wrapper from the worktree. An agy run takes 3-8 minutes and prints nothing until it finishes: the main session starts it once with `run_in_background: true` (never under `timeout`) and is notified when it exits; it blocks until the verdict, so never poll it, re-run it, or read its log before then. When it exits, read `.logs/agy-review.log` once for the verdict (the wrapper's own full log is `.logs/agy-review-<head-sha>.log`, the file the poster hashes) (`No actionable defects found.` or the `[P*]` bullets) and act on the exit code below. A sub-agent that must return the verdict runs it in the foreground. Foreground runs in the main session cost 16 h of blocked sessions over Sept–Oct 2026 (MYK9-1483).

```bash
pnpm qa:agy-review --post > .logs/agy-review.log 2>&1; echo "EXIT=$?"   # scripts/qa/agy-review.sh, always --base origin/main
```

Use `--post` with no `--` before it: pnpm forwards a bare `--` to the script.

**Author is Codex → Claude Code reviews.** A real review takes 5-20 minutes and `claude -p` prints nothing until it finishes, so a shell tool with a per-command timeout sees an empty log and kills it (Codex did exactly this on #2124 with `timeout 180 claude -p …`, twice). Never wrap the wrapper in `timeout`. Start it detached, then poll in short calls:

```bash
bash scripts/qa/claude-review.sh --detach --post $PR_NUMBER      # returns at once
bash scripts/qa/claude-review.sh --wait 240 $PR_NUMBER           # ordinary detached polling; the supervised workaround (references/codex-runs-claude-review.md) has a 25-minute limit
#   0 clean and evidence posted · 1 findings posted · 2 did not run (not a verdict) · 3 still running, call again
```

**Codex: read `references/codex-runs-claude-review.md` before the first attempt.** The review needs the macOS Keychain and the network, which `workspace-write` denies; that file has the escalation, the supervised `--detach`/`--wait` workaround, and the rules for replacing a dead or stale attempt. Never substitute a same-harness subagent review.

Two preconditions. Push first: `/code-review` reads the **remote** PR head while the evidence names your local HEAD, so the wrapper refuses (exit 2) when the two differ rather than attesting to a commit the reviewer never saw. And the wrapper lives in the tree: if `scripts/qa/claude-review.sh` is missing on your branch, your base predates it — `git merge origin/main` (that is a new head; push, then gate the new head).

Both wrappers behave identically:

| Exit | Means                                                                                   | Do                                                                                                                                                                                                                             |
| ---- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | clean (a finished run or `--wait` result); with `--post`, evidence posted for THIS head | `--detach` returning 0 only means the review started: poll with `--wait` for the verdict. Without `--post` nothing was recorded. A clean re-run does not check earlier rounds: verify each earlier finding was fixed yourself. |
| 1    | findings, posted as a non-evidence comment                                              | Fix, commit, push, re-run for the NEW head. With `--post` any clean evidence for this head was withdrawn (`<N> findings, not addressed`); without it, nothing changed.                                                         |
| 2    | not a verdict: did not complete, or evidence was not posted                             | Read the last lines. Posted findings are real: fix them, and confirm older clean evidence was withdrawn before merging. Reviewer unavailable: the outage order in Step 4 (agy, then `fallback`, then owner override).          |
| 3    | (`--wait` only) still running                                                           | Call `--wait` again.                                                                                                                                                                                                           |

The reviewer CLI's own exit code is never the verdict (it exits 0 on interrupts, usage limits and findings alike), which is why the wrappers read the log and only the poster writes evidence. Never call `codex review --commit`: it reviews one commit and can vacuously pass on a docs-only tip.

`.github/workflows/review-gate.yml` parses the comment's FIRST line into the `Review gate` commit status on the head. Concrete example — this exact line is what the checker's contract test parses, so keep one here:

```text
Review gate: agy reviewed 0a2020c7a..5af9af158 — no findings
```

The reviewer is `agy` or `claude` (`codex` is the current gate until MYK9-2392) (whichever ran, i.e. the OTHER harness). The verdict is the whole remainder of the line and must be exactly `no findings` or `<N> findings, all addressed` / `<N> findings, all fixed` — `finding(s)` is **not** accepted, and neither is a parenthetical, "not all addressed", or "no findings yet"; `1 findings, all addressed` is the singular, ugly but green. `scripts/qa/review-gate.ts --verdict "<text>"` answers 0/2 for any candidate, and the poster asks it rather than carrying its own copy of the grammar. Put detail on the comment's later lines. The status is pinned to the SHA: any later push turns it red until a new line is recorded for the new head, which is the whole point. Editing or deleting the evidence comment re-evaluates it too.

**If the reviewer is genuinely unavailable** (usage limit, outage, auth failure — not merely slow), this PR's floor is `independent` (see Step 3a). **First, MYK9-2922: if Codex AND agy have both failed and every changed file passes `fallbackEligible` (`docs/PLAYBOOK.md` § 4: only skill/command/rules-reference docs and Playwright configs), post a `fallback` review instead of an owner override.** Run 2+ distinct same-harness lenses as in Step 3a `adversarial` (this is the one case where a same-harness review counts at `independent`), then `FALLBACK_REASON_TEXT="Codex unavailable — <why>; agy unavailable — <why>" DEFERRED_REVIEW=<ISSUE-ID> REVIEW_LENSES=$'<lens one>\n<lens two>' bash scripts/qa/post-review-gate.sh $PR_NUMBER fallback <base-sha> <head-sha> "<N> lenses, all findings addressed" <log>` and re-review the deferred issue with Codex when it returns. Otherwise use the `owner` override documented there and in `docs/PLAYBOOK.md` § 4: claim `override, floor was independent`, set `OVERRIDE_REASON="<harness> unavailable — <detail>"` (or `"convergence stop — <detail>"` when the reviewer is reachable but the convergence rule says to stop the round — never write "unavailable" for that) and `DEFERRED_REVIEW=<ISSUE-ID>`, then run `post-review-gate.sh $PR_NUMBER owner <base-sha> <head-sha> "override, floor was independent" /dev/null`. Keep the PR a draft when nothing is time-pressured; when a maintainer authorizes the override, mark it ready so the status can be evaluated, and re-run the real gate once the reviewer is available.

An override with nothing worth filing cites MYK9-1591 as its deferred review. Orchestrated changes ship one PR per batch and review after the structural batch ([`docs/lessons/README.md#orchestrated-change-rounds`](../../../docs/lessons/README.md#orchestrated-change-rounds)).

**Findings:** fix every critical/high (P1/P2) finding and any medium (P3) that is straightforward (the docs-only budget below is the one case where a P2 may be deferred). Invoke `/commit`, then re-run the wrapper against the new head. **Max 5 review rounds** — escalate to the user if not clean after 5.

**Pre-existing defects** (`- [pre-existing P<n>]` bullets, which the wrapper lists after the verdict) are in code the branch did not touch, so they do not block the gate and the evidence comment carries them verbatim. Before merge, file each one as a MYK9 issue (`list_issues` with `includeArchived: true` first; a match gets a comment, not a duplicate). Do not fix them in this PR. Check the label yourself: a defect in lines the diff changed is a normal finding, whatever it is labelled (docs/lessons/README.md#review-scope-boundary).

**Two-round budget for documentation-only diffs at the `independent` floor** (skills, references and runbooks under guardrail paths; a pure `docs/` or root `.md` diff has floor `none` and needs no agy round, so the budget never applies to it). When an agy round returns only P2 or lower, two rounds is the budget. Fix every P0/P1, file the residual findings as a follow-up issue linked from the PR, and post the gate with the `owner` override above, claiming the floor `pnpm qa:review-tier` prints (`override, floor was independent`; the poster refuses a claimed floor that differs from the real one), with `OVERRIDE_REASON="convergence stop — two-round budget, docs-only diff"` and `DEFERRED_REVIEW=<follow-up issue>` (an uppercase-prefix id like `MYK9-523`; the line counts only from an OWNER/MEMBER account). The grammar has no green line for residual P2s any other way. In an unattended run, post it only when the owner's run-start approval named this budget; otherwise leave the PR open with the residual findings filed.

**Run CI once, on the head that can merge (MYK9-2237).** Every push to a non-draft PR starts a full CI run on runners every session shares, so a review that takes four fix rounds otherwise costs four runs. For a PR you opened, at the `adversarial` and `independent` floors: open it as a draft (Step C) and keep it one while review rounds are open, so fix pushes start no CI. When the gate is clean on the final head, mark it ready (`gh pr ready <pr>`): that runs CI once, and only then start the Step 5 watcher. While the PR is a draft, `Review gate` shows no status even after a clean evidence comment; that is expected, and it is evaluated again when the PR is marked ready. A red check after that is fixed, pushed and gated again as usual. Leave alone a PR that someone else opened ready, and a cloud-lane PR while its session may still push (its CI is its report, `orchestrate` `references/linear-issue-run.md`). The `none` floor and optional review skip this.

Never report the PR as ready, arm auto-merge, or merge while a review is running.

---

### Step 5: Squash-Merge from MAIN REPO

**CRITICAL: Never run `gh pr merge` from inside the feature worktree.** And never pass `--delete-branch`: its local half fails while a worktree holds the branch, and the weekly branch-janitor reaps merged remotes.

```bash
# 1. Establish the check verdict. Do NOT eyeball statusCheckRollup: "no pending"
#    fires before the CI jobs even register, an unfinished run carries a null
#    conclusion, and Vercel reports through `state` and never sets `conclusion`.
#    This reads the repo's own main-required-checks ruleset and waits for exactly
#    those contexts on the pinned SHA.
#      0 green · 1 REQUIRED check failed · 2 head moved
#      3 timeout (NOT a verdict) · 5 required green, non-required failed
#      6 PR conflicts with its base (no runs will register): merge the base in
bash scripts/qa/watch-pr-checks.sh $PR_NUMBER

# 2. Switch to main repo BEFORE merging
MAIN="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
cd "$MAIN"
```

Reading the rollup — three traps from the instruction file's LESSONS:

- A red `Vercel – …` context whose `targetUrl` ends `?upgradeToPro=build-rate-limit` is an account quota, not a verdict on the diff; GitHub leaves the PR `MERGEABLE`/`UNSTABLE`, not `BLOCKED`. Merge on the Actions jobs and say which check you ignored. (myK9Show itself no longer builds PR previews; only the guides project does.)
- A red check is a verdict on the base it ran against: if its run predates the `main` commit that fixed that failure, merge `origin/main` in and push — a rerun keeps the stale merge ref. **That push is a new head:** go back to Step 3 and Step 4, and record the gate for the new SHA before merging. Conflict resolutions and integration changes must not skip the review.
- "No pending checks" is not "settled" — and neither is "nothing failed". Seconds after a push a
  lone fast status context has nothing pending and nothing red while no CI job has registered at
  all. The watcher encodes all three traps: it pins the SHA, waits for the
  `main-required-checks` ruleset's contexts specifically, and classifies with an allowlist of
  passing conclusions so `STALE` and any future value fail closed.

The watcher also settles a lone red `Review gate` and a superseded `CANCELLED` `Evaluate review
evidence` check itself (MYK9-1946); do not judge those by hand.

| Exit | Means                                                                                 | Do                                                                                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | every REQUIRED check green                                                            | Path A. If it printed `STILL OUTSTANDING (non-required, may yet fail): ...`, decide for each name whether this diff needs its result before merging.                                                                                                 |
| 1    | a REQUIRED check failed (names the first only)                                        | STOP, not a slower Path B. Read the whole rollup; never arm auto-merge to get past a red.                                                                                                                                                            |
| 2    | head moved                                                                            | STOP. Gate and watch the new head.                                                                                                                                                                                                                   |
| 3    | timeout (NOT a verdict)                                                               | Path B.                                                                                                                                                                                                                                              |
| 4    | could not start: self-test failed, `jq` missing, or the ruleset or PR head unreadable | Believe nothing it printed. Fix what the message names (install `jq`, check the PR number and access) and re-run.                                                                                                                                    |
| 5    | required green, a non-required check red                                              | Inspect each failure. A Vercel preview whose `targetUrl` ends `upgradeToPro=build-rate-limit` is the account quota: non-blocking if this diff does not need the preview for visual QA. Judge any other failure on its merits. Say which you checked. |
| 6    | PR conflicts with its base                                                            | Merge `origin/main` in and push: a new head, so the gate runs again.                                                                                                                                                                                 |

**Path A — the watcher exited 0.** While standing approvals are `ACTIVE`, run the tripwire and the
merge as **one command** from the main checkout, with the PR number and the watched head SHA (all 40
characters) written in literally:

```bash
source supabase/.env && PGPASSWORD="$SUPABASE_DB_PASSWORD" pnpm qa:prelaunch-tripwire --merge --pr <n> && gh pr merge <n> --squash --match-head-commit <sha>
```

Never add `set -a`: it would export every secret in `supabase/.env` to each command that follows.
A cloud session handing the merge to the Mac starts a fresh Mac session for it (not one opened
for a review), names `docs/agents/standing-approvals.md`, and puts this exact command in its instructions, not a
bare `gh pr merge` (MYK9-3382: auto mode refused the bare form). A migration
PR adds `--accept-migration-hold` to the tripwire. If it is refused, report the exact refusal; do
not try another form. When the user's own words authorize the merge and standing approvals do not
apply, run `gh pr merge <n> --squash --match-head-commit <sha>` alone. Then confirm:

```bash
gh pr view <n> --json state,mergedAt
```

Do not proceed until `state == "MERGED"`.

**Path B — the watcher exited 3 (timeout — NOT a verdict):** after Step 4 has passed,
auto-merge may be armed, but only when the user explicitly authorized merging or shipping
through completion. Standing approvals alone never cover it: stop, and re-run the watcher
and the tripwire later. GitHub will squash-merge when required checks pass.

```bash
gh pr merge $PR_NUMBER --squash --auto
gh pr view $PR_NUMBER --json autoMergeRequest
```

Then follow the **Asynchronous merge protocol** in `docs/agents/issue-tracker.md`, including its
ownership and approved-handoff requirements. Proceed to Steps 6–7 only once merge is confirmed.

---

### Step 6: Close out — while the worktree still exists

Do this **before** Step 7: once the worktree is removed the harness keeps its CWD there, and later shell calls fail.

1. Confirm the merge: `gh pr view $PR_NUMBER --json state,mergeCommit`.
2. A merge is not a deploy. The frontend goes live only on the next **Deploy myK9Show** run (`gh workflow run deploy-myk9show.yml`, only when the user asks or under standing approvals, through the `deploy` skill's tripwire); its summary names the deployed commit.
3. Read the **full** issue with `get_issue` and check every criterion. Apply the single disposition/evidence contract in `docs/agents/issue-tracker.md`; do not accept automatic Done while acceptance or production proof remains owed. Record the exact next action and pending evidence rather than duplicating state/label mappings here. If a deploy or production evidence remains owed, explicitly tell the user what is pending and that merge alone did not make the fix live.

---

### Step 7: Cleanup — LAST STEP ONLY

Only after `state == "MERGED"` and `main` is updated:

```bash
# Already in main repo from Step 5
git checkout main
git pull --ff-only
git fetch --prune

# Prove the merge by SHA, not by name: a PR matching this branch's headRefName only means a PR
# with that NAME merged. Commits pushed after the merge, or a re-created branch reusing a
# template name, leave the tip ahead of what landed — that deleted an unmerged commit's branch
# on 2026-08-03.
git rev-parse <branch-name>                               # must equal
gh pr view $PR_NUMBER --json headRefOid --jq .headRefOid  # this

# git worktree remove is the ABSOLUTE LAST command — nothing runs after this
git worktree remove "<worktree path from Step 0>" --force 2>/dev/null || true
```

**The local branch stays.** `git branch -D` is a denied command in this repo's Claude Code permissions, and `git branch -d` refuses squash-merged history; the weekly branch-janitor reports merged locals. Codex may delete it after the worktree is gone, following `AGENTS.md`.

---

## Rules

- NEVER run on `main` directly
- NEVER run `gh pr merge` from inside a worktree directory
- NEVER merge, arm auto-merge, or call the PR ready while the independent review is running or unread
- NEVER substitute a same-harness subagent for the review gate
- NEVER pass `--delete-branch`; leave local branches for the branch-janitor
- NEVER remove the worktree before merge is confirmed, main is updated, AND close-out (Step 6) is done
- Any push that changes the head after the gate — including a merge from `main` — re-runs the gate
- Worktree removal is ALWAYS the final command
- If the watcher exits 6, the PR conflicts with its base: merge `origin/main` in and push (a new head, so the gate re-runs).
- If the watcher times out (exit 3), use Path B: with the user's explicit merge authorization, arm auto-merge, then watch or stop as the Asynchronous merge protocol says; under standing approvals alone, stop without arming it.
- NEVER treat "no pending checks" as green. Use `scripts/qa/watch-pr-checks.sh` — it pins the SHA, waits for the ruleset's required contexts, and fails closed on unknown conclusions.
- NEVER collapse a non-required failure into a blocking one, or into silence. Exit 5 is that case, and it carries two required confirmations.
- NEVER accept a merged PR's `headRefName` as proof a branch merged. Compare the tip SHA against its `headRefOid`.
- Verify merge via `gh pr view --json state`, not `git log` (squash-merges rewrite SHAs)
- Use `pnpm`, not `npm` or `npx`
- Max 5 verify iterations, max 5 review rounds — escalate if limits hit

## Lessons

Traps that belong to this work, moved from `CLAUDE.md` § LESSONS (MYK9-1790). Each points at its incident in `docs/lessons/README.md`; `lessonGuards.test.ts` checks every anchor here has a `**Guard:**` line.

- **A run whose conclusion is `cancelled` may be one job hitting its own `timeout-minutes`, not concurrency.** Both read identically at run level; `gh run view <id> --json jobs` tells them apart, and a timed-out job's `startedAt`/`completedAt` span is exactly its cap. `watch-pr-checks.sh` labels this for PR checks; read `main` runs yourself. (docs/lessons/README.md#cancelled-may-be-timeout)
- **Once a review reports no P0/P1 and a core that holds, route every finding against the base commit**: fix the regressions, FILE what the change only exposed. Shared-component work splits out. (docs/lessons/README.md#review-scope-boundary)
- **Run the merge tripwire as `pnpm qa:prelaunch-tripwire --merge --pr <n>`; exit 4 means the PR adds a migration.** An orchestrate run never merges one (hold table, `docs/agents/issue-tracker.md`): the plain tripwire then refuses every pre-approved Deploy myK9Show until `supabase db push`, so merged work waits on the owner. With required checks and the review gate green (owner, 2026-12-18) pass `--accept-migration-hold`; let a deploy that is already due go first under its usual gate, or say on the merge that pre-approved deploys now wait on the push. (docs/lessons/README.md#migration-merge-blocks-deploy)
