# Linear run mode

> **Codex is the `independent` gate for Claude-authored work** (owner, 2026-12-26). Run `CODEX_REVIEW_LOG="$PWD/.logs/codex-review-$(git rev-parse HEAD).log" pnpm qa:codex-review --post > .logs/codex-review.log 2>&1; echo "EXIT=$?"`, read `.logs/codex-review.log` for the verdict, and record `Codex rounds: M`. agy is only the outage fallback. If Codex is unavailable, follow the outage order in `ship-pr` Step 4.

Carries a list of `MYK9-<n>` issues, one by one, from Todo to merged, with Linear left accurate.
The model routing, dispatch protocol and review gate are in `../SKILL.md`. Everything from
"accepted and committed" to "merged and cleaned up" belongs to `ship-pr`. This file adds only
what an issue queue needs: selection, holds, Linear state and the run summary.

## Run start (the only pause)

1. **Where you sit.** The orchestrator runs from the main checkout
   (the first `git worktree list --porcelain` entry) on a clean, pulled `main`, in a session on
   an Opus-class model or better: the orchestrator writes no code, and its value is triage and
   the review gate, so a cheaper model there is the one false economy; a Fable session at high
   effort is the other extreme, and spent most of a usage window on one two-hour run
   (2026-10-26). It never edits
   files there. Every issue, or surface batch, gets its own worktree. Don't start the run from an `EnterWorktree`
   session: that isolation refuses git in the main checkout, which the merge step and the
   per-issue `git worktree add` need. `ExitWorktree` (keep) first.
2. **Selection.**
   - The owner named ids: that list, in that order.
   - No list: use **Ready for an agent** and its exact connector fallback from
     `docs/agents/issue-tracker.md`. That contract is the only selection predicate. Rank by
     priority, then by fit with `docs/goals/fall-2026-launch-readiness.md` (secretary and
     show-day reliability first), then closest to done. Group by surface before proposing:
     candidates that name the same page, sheet or flow form one batch (one branch, one PR, one
     deploy; never with money or migration work; see **Size it** in `../SKILL.md`), and a batch
     ranks by its highest-priority issue and counts as one proposal. Propose the top 3 with one line each and
     wait for one yes. This is the only question the run asks. If Ready is empty, or everything in it is
     claimed by another run, apply **Backlog promotion** (below). If no candidate is eligible for any
     other reason (all held, or human-only), or promotion finds nothing, say so and ask for ids.
     Outside that rule, never fall back to Backlog yourself.
   - **Continuous mode** applies when the owner says "overnight", "unattended", "keep going" or
     "until the queue is empty". Your one question then also states the limits, and the owner's
     yes covers all of them: the approved list first, then refills, an issue cap (default 8),
     a stop time (default 07:00 local), and how many issues may be in flight at once on the
     cloud lane (default 4; see **Lanes**). Record the limits in the ledger header.
3. **Preflight.** One `get_issue` call proves the Linear connector works. If it's down, stop: a
   run that can't write Linear can't leave it accurate. Check that `codex --version` answers; if
   it doesn't, check `agy --version`, the outage fallback (`ship-pr` Step 4). Only if neither
   answers, say before starting that `independent`-tier PRs will wait unmerged unless the
   `fallback` review or an owner override applies.
   For the cloud lane, `claude --version` and `claude auth status` must answer from the Bash
   tool (`loggedIn: true`; `claude auth login` is a one-time owner step), and the dispatch
   must run without a permission dialog. It does when it goes through
   `scripts/cloud/dispatch-cloud-session.sh` from the Bash tool, which the project pre-approves
   (`Bash(*)`). It did not through the Terminal-panel tool, which the auto-mode classifier
   judges per call: on 2026-10-26 it sat on "Allow Claude to run a command in your terminal?"
   with nobody there (MYK9-1437), and a project-level `autoMode` rule cannot fix that, since
   the CLI reads those only from user, flag or managed settings. A permission dialog on a
   dispatch is a run finding: an unattended run would have held there until the stop time.
   The first dispatch is the real test, since it prints a session URL within a minute or
   fails in the open.
   Review Blocked work under the shared restoration/ownership rules before selecting new work;
   a past capability hold is not proof that the capability is still unavailable now.
4. **Ledger.** Keep `<scratchpad>/orchestrate-run.md` with one row per issue: id, premise,
   approach, tier, lane, worktree or cloud session URL, branch, PR and its head SHA (cloud
   lane: the `headRefOid` last reviewed or pushed), outcome and reason, plus
   the Mac heavy-job count at each spawn. Update it at every state change, so a compacted
   context or a crash can resume from it.
5. **Continuous mode only: keep the Mac awake.** Call `request_keep_awake` (the `ccd_host` tool)
   so the machine can't sleep mid-merge. If it's unavailable, say so before starting.

## Per-issue loop

**Continuous mode: check the stop conditions before EVERY issue**, approved or refill. End the
run (go to Run end) when any of these holds:

- the issue cap is reached (each issue attempted counts, held ones included);
- it's past the stop time. Never start an issue after the stop time; an in-flight one finishes
  or follows the shared asynchronous-merge boundary/handoff protocol;
- the last two issues both ended in a hold. That pattern means something systemic (a red `main`,
  Codex down, a broken connector), and more attempts would only burn budget.

Issues run in parallel only when their expected file sets are disjoint. How many run at once
depends on the lane: the Mac's 3-heavy-job cap governs the local lane and every review, and the
cloud in-flight limit governs the cloud lane.

## Lanes

Triage decides where each issue's implementer runs and records `lane: local` or `lane: cloud`
in the ledger row. The orchestrator stays on the Mac either way: triage, the premise and
approach, the review gate, the Codex review, the merge and the close-out never move.

| Lane      | Implementer runs in                                        | Counts toward the Mac cap                                     | Default for                                                                                                                                |
| --------- | ---------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **local** | A worktree under `$MAIN/.claude/worktrees`, as a sub-agent | Yes: the implementer, its suites, verifiers, `/simplify`      | Anything that needs the Mac: an E2E or browser repro, `apps/myk9show/.env.local`, staging credentials, a dev server, a migration, Ops work |
| **cloud** | A Claude cloud session started with `claude --cloud`       | No for the implementer; yes for its Codex review and verifier | Code-plus-unit-test work whose acceptance a cloud checkout can prove: a bug with a failing test, a refactor, copy, a typed data-path fix   |

Cloud lane limits: at most 4 issues in flight at once (the owner's yes at run start covers the
number), and the Mac count still includes every Codex review of a cloud PR, so reviews queue
behind the cap even when four implementers are running. Cloud sessions have no `.env.local`,
no staging passwords, no Codex and no Linear; anything an issue needs from that list keeps it
local. The owner's rule from 2026-09-26 holds: **never message a cloud session**. A review
round is a fresh session (below), and the Mac reads results from the PR, never from the
session.

Only the Mac dispatches (shared rules, Workflow: Machines). In a shell with no `script(1)`, such
as Git Bash on Windows, `dispatch-cloud-session.sh` exits 5 at once and starts nothing. Do not
retry it and do not start the session by hand: hand the dispatch back to the Mac.

Why `claude --cloud` and not the app's `start_session` with a cloud target: the picker behind
`start_session` is only available while it is on screen (`list_start_targets` reports
`not_on_screen` otherwise), so an unattended run cannot rely on it. `claude --cloud` is a
terminal command the run can type itself; it produced PR #2937 (MYK9-1122) on 2026-10-12.

### 1. Triage (orchestrator, before any state change)

- `get_issue` with `includeRelations: true`. Read the **full** description, acceptance
  criteria, linked plan or OpenSpec change, and the latest comments. If the issue names an
  OpenSpec change, run it in OpenSpec mode instead.
- **Already fixed?** If the fix may already be on `main`, dispatch the `verifier` against
  `main` with each acceptance criterion as an item. The root then
  fresh-reads the full issue and checks every criterion, including production/acceptance proof.
  Record the evidence and apply the shared closeout contract; code on main or the helper's
  report alone cannot establish Done.
- **True, and fixed how?** Run "Verify, then weigh" from `../SKILL.md`: reproduce the claim
  on `main`, check it against archived issues and INTENT, and write the `premise:`,
  `approach:` and `size:` ledger fields. Route rejected premises through the shared disposition
  table. A split issue's sub-issues join the run queue in its place; the parent is not dispatched.
- **Pre-work stops:** use the **Dispositions and holds** table in
  `docs/agents/issue-tracker.md`, including its state, label, owner and resume record.
  Evaluate every pre-work trigger in that table before dispatch, including money/owner approval,
  owner-only acceptance actions and unknown ownership checks. Run `pnpm qa:inflight <expected paths>`;
  exits 1 and 2 both stop dispatch. Check In Progress issues naming those paths and `list_sessions`
  too. A held issue is not proof its unmerged work can be overwritten.
- Choose the executor from the full issue/runbook: Ops work follows its operational procedure,
  not a generic code implementer solely because it is Todo. For implementation work, pick the
  tier and the lane (see **Lanes**), and write both in the ledger row.

### 2. Start

Both lanes share these names; set them before the lane split, once per issue, so a cloud-only
run has them for the watch and the review worktree below. `$BRANCH` is chosen here only on
the local lane. A cloud session works on the branch its harness provisions, named
`claude/myk9-<n>-<words>-<random>` and the only branch it may push to (dry run 2026-10-26,
both sessions), so on the cloud lane `$BRANCH` is read back from the PR in step 3.

```bash
MAIN="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
N=<n>; SLUG=<3-5-word-kebab>
PREFIX="claude/myk9-$N-"  # codex/ when Codex implements; the prefix declares authorship
WT="$MAIN/.claude/worktrees/myk9-$N"
```

**Local lane:**

```bash
BRANCH="$PREFIX$SLUG"
git -C "$MAIN" fetch origin main
git -C "$MAIN" worktree add "$WT" -b "$BRANCH" origin/main
(cd "$WT" && bash scripts/bootstrap-worktree.sh)
```

Keep the `cd` inside the subshell: a bare `cd` moves the orchestrator's own working directory
into the issue worktree. `git -C "$WT" status --short` must be empty afterwards.

Then `save_issue` → **In Progress** and, in the same step, post the claim comment from the shared
rules (Gates step 1) with the ledger row's session, branch and `$WT`. Write the ledger row. A surface
batch does this once per issue: every issue In Progress with its own claim comment and ledger row,
all naming the same branch and `$WT`.

**Cloud lane:** no worktree yet (`$WT` is created only once the PR exists, below).
Write the prompt to `<scratchpad>/cloud-myk9-$N.md` with the Write tool and dispatch it from
the Bash tool:

```bash
bash scripts/cloud/dispatch-cloud-session.sh "<scratchpad>/cloud-myk9-$N.md"
```

The script runs `claude --cloud "<prompt>" --permission-mode dontAsk --disallowedTools
mcp__claude-code-remote__create_trigger --model sonnet` under a pseudo-terminal (the CLI
needs a TTY and the Bash tool has none), bounded at 90 s, and prints `SESSION_NAME=`,
`SESSION_URL=` and `DISPATCH_LOG=` lines on success. It never retries. Why each flag:
`dontAsk` denies anything that would prompt, and the denied tool is the scheduled-trigger
tool with which a session armed a "safety-net check-in" nobody asked for on 2026-10-26 and
then sat on a delete-trigger prompt (verified the same day, CLI 2.1.296: a check session in
don't-ask mode had its `create_trigger` call denied at once and posted its `gh api` comment
with no prompt). `--model sonnet` gives the cloud implementer the model its role file gives a
local one (verified 2026-10-26: the session footer read Sonnet 5.5; without it the cloud
default was the orchestrator's own model at high effort, for one-file fixes). Re-check both
on the first dispatch after any CLI upgrade: their effect on `--cloud` is CLI behaviour, not
repo behaviour.

Record the URL in the ledger row (`lane: cloud`, `$PREFIX`). **In the same turn, start the
stall watcher** with the Bash tool's `run_in_background`, passing the dispatch time:

```bash
bash scripts/cloud/watch-cloud-session.sh "$N" first "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
```

A cloud session cannot be messaged and never reports a stall, so only this deadline catches
one (a fix session sat for over two hours on 2026-10-31 before anyone looked). Its exit codes
are in step 3. Only now `save_issue` →
**In Progress** with the same claim comment (branch "none yet, prefix `$PREFIX`", worktree
"cloud session <url>"): the claim waits for the session to exist. A dispatch that prints no
URL (exit 3 or 4) is a hold through the shared table (a capability hold naming the dispatch
log, `$PREFIX` and the dispatch time), **never a re-dispatch**: a timed-out or silent dispatch
does not prove the session was not created, so a second dispatch could be a second writer on
the branch, and a sign-in error fails the same way on a retry (`claude auth login` is the
owner's fix). Keep the dispatch log for the owner.

The prompt has the dispatch protocol's three parts (task text, premise and approach,
pointers), preceded by this cloud preamble, filled in:

```
You are the implementer for MYK9-<n> in rbeezley/myk9-platform, running in a Claude Code
cloud session. Read `.claude/agents/implementer.md` first and follow it as your own rules;
the differences below come from running in the cloud and win where they conflict.

1. Setup: `MYK9_TOOLS_DIR=/usr/local/bin bash scripts/cloud/setup.sh`, then
   `pnpm cloud:preflight --role=implementer`. A missing tool is a BLOCKER you report in the
   PR body, never a pass. `pnpm typecheck` needs the environment's NODE_OPTIONS heap flag.
2. After setup, and before any push, confirm the push-hold hook is active:
   `git config core.hooksPath` must print `.githooks` (setup sets it; if it does not, stop
   and report it as a BLOCKER in the PR body). Work on the branch this session was
   provisioned on (`git branch --show-current`): it is the only branch you may push to, and
   its name should start with `claude/myk9-<n>-`. Never create or switch branches. If the
   name does not start with `claude/`, stop without pushing (the run's deadline turns that
   into a hold); if it starts with `claude/` but not `claude/myk9-<n>-`, carry on and say so
   under CONCERNS. Commit with the Claude Co-Authored-By trailer on every commit; the branch
   prefix and the trailers are cross-checked. Push whenever you have a commit worth keeping;
   nothing is lost if the session ends after a push.
3. In this session `gh api` works but `gh pr`, `gh issue` and `gh api --paginate` do not
   (the proxy rejects GraphQL). Push with `git push -u origin HEAD`. Open the PR ONLY when
   the work is done and everything `implementer.md` lists under Tests and Finishing passes
   (the three affected-test sets, typecheck, lint), plus `pnpm typecheck` and `pnpm lint`
   from the repo root, since CI runs both and nobody can hand you a failure afterwards.
   Open it as a READY (non-draft) PR via
   `gh api repos/rbeezley/myk9-platform/pulls -f title=... -f head=<branch> -f base=main
   -F draft=false -F body=@<file>` (`-F` reads the file; `-f` would send the filename as the
   body). The PR's existence is how the Mac learns you finished.
   Follow `.github/pull_request_template.md`; put the implementer report
   (FILES / APPROACH / TESTS / TYPECHECK / LINT / CONCERNS) under Test plan, verbatim, because you
   cannot message the orchestrator. Reference the issue as `Fixes MYK9-<n>`.
4. Never: post a `Review gate:` comment, run a review, merge, touch Linear, run
   `supabase db push` or `supabase functions deploy`, spawn sub-agents, or message anyone.
5. If Linear or GitHub is unreachable, proceed from the task text below; it is complete.
6. Wait for every test you started before ending your turn. A hang over 30 s is reported
   under CONCERNS, not retried.
7. Never schedule a trigger, check-in, wakeup or cron, and never create a scheduled task.
   When the PR is open and your report is in its body, end your turn: nothing watches the
   PR from your side, and the Mac reads only the PR.
8. Once the PR is open the Mac may be writing to this branch too. If you are woken again
   (a red check, a findings comment), run `git fetch origin` and compare `origin/<branch>`
   with your local HEAD before touching anything:
   `git rev-list --count HEAD..origin/<branch>`. Anything but `0` means the remote has
   commits you do not have, so the Mac has taken the branch over: change nothing, push nothing, end your turn. If
   it has not, fix only what the red check or the comment names, push once, and add a PR
   comment starting `Cloud fix for <new sha>:` that says what changed, because a push alone
   is easy to miss.
```

Dispatch the next cloud issue only after this one's URL is recorded, and only while the
in-flight count is under the limit. Cloud dispatches do not touch the Mac heavy-job count.

### 3. Implement and review

**Local lane:** dispatch per `../SKILL.md` with `$WT` as the worktree path. Don't pass
`isolation`: the worktree already exists, and the implementer works only under `$WT`.
Afterwards, confirm with `git -C "$WT" status` that the changes landed there and that `$MAIN`
is still clean. Run the review gate, with a maximum of 3 rounds.

**Cloud lane:** wait for the PR, then review it in a local worktree.

- **Watch for the PR**, bounded: every 60 s, by prefix and issue reference, never by an
  exact branch name, since the harness chose it:

  ```bash
  gh pr list --state open --limit 50 --json number,isDraft,headRefName,headRefOid,body |
    jq -r --arg p "$PREFIX" --arg n "$N" '.[] | select(.isDraft | not)
      | select(.headRefName | startswith($p + "plan-") | not)
      | select((.headRefName | startswith($p))
               or ((.headRefName | startswith("claude/")) and (.body | test("Fixes MYK9-\($n)\\b"))))
      | "\(.number) \(.headRefName) \(.headRefOid)"'
  ```

  A hit sets `BRANCH=<headRefName>` for everything below (review worktree, fix sessions,
  merge) and goes in the ledger row. `.[]`, never `.[0]`, which turns an empty list into a
  false hit. **Every cloud session
  the run starts has a stall watcher**, started in the same turn as its dispatch (step 2) and
  recorded in the ledger beside the session URL, in every mode, continuous or not. Its
  deadlines: **no branch pushed in 30 min**, **no ready PR in 60 min** (both from dispatch),
  and, in fix mode, **no new head 10 min after the review's findings comment** (after the
  dispatch, if no findings comment is visible). The session URL that `claude --cloud` printed is the proof
  it started; a session that dies before working is caught by its deadline like any other. The
  watcher's exit is the signal; read it from its own exit code (`WATCH_EXIT=$?`), not a wrapper's:

  | Exit | Meaning                                                     | Action                    |
  | ---- | ----------------------------------------------------------- | ------------------------- |
  | 0    | ready PR open (first) / new head landed or gate clean (fix) | continue to review        |
  | 10   | no branch pushed within 30 min                              | local takeover            |
  | 11   | branch pushed, no ready PR within 60 min                    | local takeover            |
  | 12   | fix mode: no new head 10 min after findings                 | local takeover            |
  | 3    | `gh` unreachable: NOT a stall, no verdict                   | look, restart the watcher |
  | 2    | usage error only                                            | fix the invocation        |

  **A stall (10, 11 or 12) is a local takeover, with no owner question**: the Mac cannot tell a
  slow cloud session from a dead one, so the deadline itself is the decision. Set `$BRANCH` for this issue first, never reuse an earlier issue's. On exit 12 it is the
  PR's head branch. On exit 11, list this issue's branches
  (`git -C "$MAIN" ls-remote origin "refs/heads/claude/myk9-$N-*" | grep -v "refs/heads/claude/myk9-$N-plan-"`,
  because a design-first plan branch `claude/myk9-$N-plan-<topic>` is not the session's): exactly one means it is
  the session's; more than one (a leftover from an earlier attempt) is a hold naming them,
  never a guess. On exit 10 nothing was pushed, so `BRANCH="$PREFIX$SLUG"`, cut from
  `origin/main` (`git -C "$MAIN" worktree add "$WT" -b "$BRANCH" origin/main`). Otherwise fetch
  it into the issue worktree (`git -C "$MAIN" fetch origin "$BRANCH" && git -C "$MAIN" worktree
add "$WT" "$BRANCH"`) and dispatch a local implementer on it with the session's task text (for 12 the task is the findings, fixed in `$WT`). The takeover
  pushes commits on top and never force-pushes or rebases the cloud branch, which is the "never
  two writers" rule: do not message the session, and do not start a second cloud session on the
  same branch. Record the takeover in the ledger (issue, exit code, session URL, branch). The
  run's stop time ends any wait it reaches first. Polling never runs without one of these
  endpoints.

- **Review worktree:** when the PR exists,
  `git -C "$MAIN" fetch origin "$BRANCH" && git -C "$MAIN" worktree add "$WT" "$BRANCH"`, then
  `(cd "$WT" && bash scripts/bootstrap-worktree.sh)`. From here the review gate is the one in
  `../SKILL.md`, run inside `$WT`: read the diff, the checklist, the `verifier` for any repro,
  `pnpm typecheck` yourself on the final round. The PR body's report is the implementer's
  report; treat it the same way (verify, don't trust).
- **The remote head is the truth, and it can move.** A session that has opened its PR is
  often still alive: it wakes on its own red CI as well as on a findings comment, and pushes
  (MYK9-1795, 2026-11-09: two commits landed while two local fix rounds were under way, and
  the Mac's push was rejected). Write the PR's `headRefOid` in the ledger row when the review
  worktree is created, and compare it with
  `git -C "$MAIN" ls-remote origin "refs/heads/$BRANCH"` at three points: before dispatching
  or starting any local fix round, when that round reports, and immediately before every
  push. If it moved, stop writing: fetch, read `git log` and `git diff` for the new commits
  (they are unreviewed code, whatever their size), bring them into `$WT` with
  `git merge --ff-only` while the tree has no local commits or a normal merge once it has
  (the fast-forward-or-hold rule under **Findings** covers only the posted-findings wait,
  during which the Mac must not have written at all), re-run the affected tests, and update
  the ledger's head. Keep a session fix that is right;
  when a local round already made the same fix or the session's change is one the review
  rejected, say which in the merge commit message and on the PR. Wait for the PR's first CI
  verdict before the first local round when the PR body shows lint or the full typecheck
  was not run: a red check there is the likeliest reason for the session to push again.
- **Findings:** you cannot send them to the session that wrote the code, and a fresh cloud
  fix session is **no longer offered**: setup, install, build and a push do not fit in the
  10-minute deadline. Start the watcher in fix mode in the same turn the findings are posted
  (`run_in_background`):
  `bash scripts/cloud/watch-cloud-session.sh "$N" fix "$(date -u +%Y-%m-%dT%H:%M:%SZ)"`.
  Findings that were never posted on the PR (your own review gate) get no watcher: the session
  cannot see them, so fix them yourself in `$WT` at once, as for exit 12, after the remote-head
  check above: unposted findings do not stop the session pushing for its own reasons.
  It reads the findings comment (`Codex findings for <sha>`, `Agy findings for <sha>`, `Claude findings for <sha>`, or a
  `Review gate:` withdrawal, from a trusted author) and gives the still-running session 10
  minutes from that comment to push a head that no longer starts with the reviewed SHA. Exit 0
  means it self-fixed: re-review the new head. **Exit 12 means fix the findings yourself in
  `$WT`** (this is you implementing, a local takeover that counts in the run stats), on top of
  the existing branch: never force-push or rebase, and if the push is rejected because the
  session landed a head meanwhile, fetch, merge it in, re-run the affected tests and push. If
  the defect list is short, you may also fix it in `$WT` at once, without waiting for the
  session.
  Never push to the branch while the session may still be running and its deadline has not
  passed: a self-fix is finished when its push lands (`git -C "$MAIN" fetch origin "$BRANCH"`
  shows the new head). The fetch moves only the remote-tracking ref, so before re-reviewing
  bring the review worktree to that head: `git -C "$WT" merge --ff-only "origin/$BRANCH"` on a
  clean tree (`git -C "$WT" status --short` empty; a refused fast-forward means the Mac and the
  session both wrote outside the deadline rule, so stop and hold; a session that pushed for
  its own reasons while a local round was under way is the other case, handled under **The
  remote head is the truth** above). Then re-run the gate on the
  head the worktree is now at. **Max 3 rounds**, as on the local lane.

- **The branch's owner is the cloud session until its PR exists.** Before the PR, the Mac
  never fetches it into a worktree to "help".

**Mid-work stops** (leave the PR as a draft or open no PR, then apply the shared disposition
table and its complete hold record):

- the diff turns out to touch money, or needs an owner decision;
- a second review finding on the same path, or a finding in code the previous fix introduced
  (the convergence rule). Post the restructure proposal, not another patch;
- a test runner hangs for more than 30s, or required CI is still red after two fix attempts;
- the implementer failed 3 review rounds and escalation would need Opus.

The table covers every trigger above. Check **Blocked work** at resume; a held issue must not
disappear merely because its priority is Medium/Low or its implementation is unfinished.

**E2E repro runs** need the main checkout's `apps/myk9show/.env.local` (bootstrap doesn't copy
it): `set -a; . "$MAIN/apps/myk9show/.env.local"; set +a`, then run the spec pinned to its own
port (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:<port> PLAYWRIGHT_PORT=<port>`) so it doesn't
attach to another worktree's dev server. Never print the env values. When the `verifier` runs
the spec, put that sourcing line and the port in its prompt.

### 4. Ship

**Local lane:** first un-commit the implementer's `wip:` commits, so that `ship-pr`'s
`/simplify` and `/commit` (which scope from uncommitted changes) see the whole diff:
`git -C "$WT" reset --soft "$(git -C "$WT" merge-base origin/main HEAD)"`. Use the merge base,
never `origin/main` itself, which may have moved. Then run `ship-pr` from `$WT` (Steps A–C, 3a,
4, 5). **Cloud lane:** the PR already exists and its commits are the implementer's, so there
is nothing to un-commit; run `ship-pr`'s existing-PR path from the review worktree (Steps 1–3,
then 3a, 4, 5). This run's authorization covers the push, the PR and the squash-merge on both
lanes. Additions specific to the run:

- **PR references:** use the shared linking contract: final implementation uses `Fixes`;
  partial PRs and documentary follow-ups use `Ignore`. The root reconciles every merge.
- **Step A (simplify):** under 150 changed lines, your line-by-line review read is the simplify
  pass, so don't spend three more agents on it. Larger diffs run `/simplify`.
- **Ratchet:** `pnpm qa:code-quality-ratchet` from `$WT` when the diff adds lines to an
  existing file.
- **`adversarial` floor:** dispatch two `sonnet` lenses (read only, distinct bug-finding
  angles) in parallel. Fix or evidence every finding, then **re-run both lenses on the new
  head**: `post-review-gate.sh` posts "all findings addressed" only over a clean final log.
  Paste the output of `bash scripts/qa/review-contract.sh` into each lens prompt: it is the
  contract Codex gets, likelihood cap included, so a capped finding comes back as a
  non-blocking `[unlikely P3]` instead of a `[P3]` that forces another round. A valid clean
  opening is `No actionable defects found.` The final log must contain no finding bullets or
  findings JSON, including fixed findings; preserve earlier findings/dispositions in separate history.
- **`independent` floor pre-pass:** before the first `pnpm qa:codex-review --post`, run the
  `ship-pr` Step 4 pre-pass (one read-only `sonnet` lens on the diff, fixes committed, nothing
  posted) and record `pre-pass: N findings fixed` and `Codex rounds: M` in the PR body.
- **Docs-only two-round budget:** `ship-pr` Step 4 states the rule and its run-start
  condition; this run posts that override only when the approval at Run start named the budget.
- **Migration in the diff:** carry it through the PR and review gate (`migration-auditor`
  is one adversarial lens), then **do not merge** in this run. Route the owner's merge/deploy
  action through the shared table. Never push a migration from an unmerged branch.
  The tripwire enforces it: `pnpm qa:prelaunch-tripwire --merge --pr <n>` exits 4 when the PR
  adds a migration (every pre-approved deploy would wait on `supabase db push`). Exit 4 means
  hold with `needs:operator`; `--accept-migration-hold` is allowed once required checks and the review gate are green (owner, 2026-12-18), but an orchestrate run still holds migration issues.
- **Codex unavailable on an `independent` floor** (after the `ship-pr` Step 4 outage order): leave the PR open and route the unavailable
  reviewer through the shared table. No same-harness substitute, no owner override from an agent
  (the docs-only budget above is the one exception, and only when the run-start approval named it).
- **Watcher exit 3:** follow ship-pr Path B and the shared **Asynchronous merge protocol**;
  an approved stop-time handoff records the named next executor and resume action.
- **Read the watcher's own exit code** (`…; echo "WATCH_EXIT=$?"`), never a wrapper's. The
  watcher itself waits out a queued comment-triggered `Review gate` run, so exit 1 on it is real.
- **Watcher exit 1:** a fix attempt, which counts toward the two-red-CI hold. Exit 2 means a new
  head, so re-run the gate.

### 5. Close out (worktree still exists)

A merge now queues the linked issue In Review under the team's automation. Always reconcile
the actual state and evidence explicitly after a fresh read:

1. `gh pr view <n> --json state,mergeCommit` shows `MERGED`.
2. A fresh `get_issue` (a nightly job may have appended criteria). Check every criterion against
   the merged diff and the tests that ran.
3. Apply the shared disposition/evidence contract to the post-merge state and pending labels.
   Never accept automatic Done while any criterion remains owed. Every owed item becomes a
   `verify:*`/`needs:*` label or an issue relation, never prose alone. When nothing is owed
   after the merge (every criterion met by the merged diff, the tests and the review gate, no
   label, no open blocker or sub-issue), move the issue to Done now; do not leave it In Review.
4. Comment on the issue:

```markdown
**What changed** — <2-4 bullets>
**Checks run** — <commands and results; review gate line; CI watcher verdict>
**PR** — <url> (merged <sha> | open: <why>)
**Risks / remaining work** — <or "none">
**Verifier gap** — <escaped bugs only: `verifier gap:` line from issue-tracker.md "Escaped bugs">
**Acceptance criteria** — <each criterion: met (evidence) | owed (what, by whom)>
**Run notes** — implementer <model>, <N> review rounds, judgement calls: <list or "none">
```

Then `ship-pr` Step 7 from `$MAIN`. A worktree that was created locked needs
`git worktree remove -f -f "$WT"`. Worktree removal is the last command for that issue.

## Refill (continuous mode)

When the approved list is finished, don't end the run. Pick the next issue yourself, without
asking:

1. **Re-query fresh.** Read **Ready for an agent** again (or its documented Todo/filter fallback), rather than reusing the run-start
   list, because the board changes overnight. Rank by the same rules, and drop every issue
   already attempted this run, whatever its outcome. Read Backlog only when the trigger in
   **Backlog promotion** (below) holds. If nothing eligible is left after that, the run ends.
2. **Pick the top-ranked eligible issue** and run the per-issue loop, starting with the stop
   check and then Triage, whose holds still apply. Mark it `refill` in the ledger, so the
   summary separates the issues the owner approved from the ones the run chose.

## Backlog promotion (Mac run, cloud lane)

The owner's standing rule (2026-11-25, reconfirmed 2026-12-18; MYK9-3220): when Ready for an agent
is empty, or everything in it is claimed by another run, the Mac orchestrator promotes Backlog
bugs to Todo itself to fill free cloud slots. That is the whole trigger: a Ready queue whose issues
are held or human-only does not open Backlog. This is the only way a run reads Backlog, and nothing
is promoted for the local lane.

**When.** At run start with no named ids, the candidates go into the usual top-3 proposal, and the
owner's one yes covers them. At refill in continuous mode the run promotes without asking. Either
way, promote only into a free cloud slot: a promoted issue counts toward the cloud in-flight limit
and the issue cap, and the stop time applies.

**Which issues.** All of these must hold:

- it carries the `Bug` label;
- it has no `Parked`, `needs:*` or `changes-needed` label, and every blocker is resolved the
  way the Ready fallback in `docs/agents/issue-tracker.md` requires;
- its description and comments give no reason it waits in Backlog (an issue held there on purpose
  stays there, whatever its priority);
- nobody has claimed it and it is not In Progress anywhere: no live claim comment, and
  `list_sessions` shows no session on it;
- it is cloud-eligible under **Lanes** (no migration, nothing that needs the Mac).

**How.** Run Triage first, while the issue is still in Backlog. Triage reproduces the premise and
names the expected paths; they must be disjoint from every issue in flight, and
`pnpm qa:inflight <expected paths>` must exit 0. Every hold applies as it does to any other
issue, money included (`../SKILL.md` holds money work in an unattended run). An issue that passes
moves to Todo (`save_issue`) and on to **Start**; one that does not follows the **Dispositions and holds**
table and is not promoted. The claim comment adds `promoted under standing rule 2026-11-25`, and the ledger row
is marked `promoted`, so the summary separates these issues from the approved and refill ones.

## Run end

1. **Leftovers:** `git worktree list` shows only the expected worktrees (merge-pending ones are
   listed in the summary). `gh pr list --author @me --state open` shows only PRs the summary
   names. `ps -eo pid,etime,command | grep -E 'sleep|vitest'` finds no orphans. Every cloud
   session the ledger names ended in a PR, a recorded takeover or a recorded hold, with its dispatch log kept under
   `.logs/` (a hold names the log). Dismiss any background-task chips that the run absorbed.
2. **Summary**, as the final message (and a push notification when the owner is away):

```markdown
| Issue    | Outcome            | PR    | Reason / owed                                      |
| -------- | ------------------ | ----- | -------------------------------------------------- |
| MYK9-123 | merged · Done      | #2870 | —                                                  |
| MYK9-456 | merged · In Review | #2871 | browser walk of /at-show scoring                   |
| MYK9-789 | held · Todo        | —     | money-code approval question; shared table applied |
| MYK9-321 | held · Todo        | —     | not reproduced; owner premise decision owed        |
| MYK9-654 | held · In Progress | #2872 | draft PR paused for an owner restructure decision  |
```

Add a line **listing every local takeover of a cloud session** (issue, watcher exit code,
session URL, branch), or "no takeovers". Follow it with the orchestration stats from `../SKILL.md` (including the deferred-review tally)
and one line listing every judgement call made without asking. Every `Deferred re-review:`
issue this run filed carries a `show-day` / `polish` / `theoretical` verdict per
`docs/agents/issue-tracker.md` § Deferred review findings; the `show-day` ones are the next
wave's first batch. In continuous mode, add one line naming the stop condition that ended the
run, and mark each `refill` and `promoted` issue in the table (e.g. `MYK9-321 (refill)`,
`MYK9-322 (promoted)`).

## Common mistakes

| Mistake                                                     | Instead                                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Treating an automated status as acceptance proof            | Fresh-read all criteria and reconcile the actual post-merge state                                                              |
| Dispatching the issue's criteria without reproducing them   | Reproduce on `main` first; hold what you cannot see                                                                            |
| Building the issue's Recommendation as written              | Weigh an alternative; the criteria are the contract, not the fix                                                               |
| Picking raw Todo or Backlog without eligibility checks      | Ready or its qualified fallback; judge risk from the diff at ship time                                                         |
| Handing a refund fix to sonnet "because it's small"         | Money is held, whatever its size                                                                                               |
| Letting the implementer push, open the PR or post the gate  | The orchestrator owns every shared-system write                                                                                |
| Retrying a red CI a third time                              | Hold after two attempts; unfinished code stays In Progress                                                                     |
| Removing a merge-pending worktree                           | Keep it; named executor reconciles merge/evidence before cleanup                                                               |
| Ending an overnight run when the approved list is done      | Refill from Ready/qualified fallback until an approved stop condition                                                          |
| Reusing run-start Ready results for refills                 | Re-query and requalify; the board changes overnight                                                                            |
| Messaging a cloud session, or pushing to its branch early   | Read its PR; give its self-fix 10 min, then fix locally in `$WT`                                                               |
| Treating cloud implementers as free of the Mac cap entirely | Their Codex reviews and verifier runs still count; queue those at 3                                                            |
| Sending an E2E-proven issue to the cloud lane               | No `.env.local` or staging there; it stays local                                                                               |
| Watching `gh pr list --head <name>` for a cloud PR          | The harness names the branch; match `$PREFIX` or `Fixes MYK9-<n>`, minus `$PREFIX` + `plan-` heads; read `$BRANCH` from the PR |
| Dispatching a cloud session without starting its watcher    | Start `watch-cloud-session.sh` in the same turn; a stall exit is a local takeover, no owner question                           |
| Holding or re-dispatching on a missed cloud deadline        | Take over locally on the existing branch; push on top, never force-push                                                        |
| Letting a cloud session schedule its own check-in           | The preamble forbids triggers; `--permission-mode dontAsk` denies whatever would prompt                                        |
| Starting a local fix round on the head you fetched earlier  | Compare the ledger's head with `ls-remote` before the round, after it and before the push                                      |
| Accepting an implementer's scoped test run as coverage      | Its report must name the `vitest related` run, `src/test/ci`, lint and the test typecheck                                      |
