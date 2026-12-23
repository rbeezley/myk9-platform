# Playbook — "I want to do X, what's the sequence?"

A decision tree for common scenarios in this repo. Each recipe is a short numbered sequence naming the exact skill/command to invoke, in order. When in doubt, start here before improvising a workflow.

See also: [`CLAUDE.md`](../CLAUDE.md) for hard rules (worktrees, merges, migrations, Auto Mode gates).

---

## 1. New feature (design-level / spans multiple files or a schema change)

1. Clarify the idea before committing to an approach: investigate the problem in code, read `docs/INTENT.md` for UX-facing work, and settle product questions with the owner.
2. `opsx:propose` — creates the OpenSpec change (`openspec/changes/<id>/`) with proposal, design, specs, and `tasks.md` in one step. This **is** the plan — do not also write a `docs/plan-*.md` for the same work.
3. Implement: `opsx:apply` (direct) or `orchestrate` (cheaper-model sub-agents implement, you stay as reviewer/gatekeeper; it also runs a picked list of Linear issues to merge) or `opsx:ship` (full end-to-end: propose → implement → PR → review → merge → archive, autonomous).
4. `opsx:verify` — confirm implementation matches the change artifacts before archiving. It runs `pnpm qa:openspec-proof <id>` and requires the printed proof files to run green. Every ADDED or MODIFIED scenario ends with a `- **PROOF** <repo-relative test path> :: <test name substring>` bullet (`:: <name>` may be omitted only for `.sql` files; prefer a Playwright spec or SQL behaviour test). `pnpm qa:openspec-proof --report` counts unproven scenarios per main spec; existing specs are not backfilled.
5. `opsx:archive` — closes out the change. `tasks.md` must show a testing phase completed (config's task rules enforce this).

**When to use `docs/plan-*.md` instead:** multi-change roadmaps, audits whose findings are the deliverable, and living reference material (token tables, specs — promote these to `openspec/specs/` via `opsx:sync` instead). If a `docs/` plan already exists when the change is created, add `> Tracked in openspec change: <id>` under its status line.

**Duplication check first (always):** before any new page/sheet/dialog — search for the existing surface. If it looks like it duplicates an existing page, add a link, don't reimplement. See CLAUDE.md § "Current development phase."

## 2. New feature (small, no spec needed — a component, a bugfix-sized addition)

1. Settle intent and requirements before implementation: read `docs/INTENT.md` for UX-facing work, run the duplication check above, and ask the owner when the behavior is a product decision.
2. Write the test first and watch it fail for the right reason.
3. Implement.
4. `/simplify` — constructive cleanup pass (three passes: efficiency, quality, reuse; parallel agents only on a large diff, per the skill). Auto-fixes safe wins.
5. `/harden` — adversarial stress-test (3 parallel agents try to break it: edge cases, state corruption, security holes). **Skip it when the review floor is `independent`**: agy hunts the same class of defect at the gate, so harden there is three agents of latency ahead of a stronger reviewer (MYK9-1789). Nothing is committed yet, so read the floor from the working diff: `{ git diff --name-only "$(git merge-base origin/main HEAD)"; git ls-files --others --exclude-standard; } | sort -u | pnpm --silent qa:review-tier --files-stdin`. Run harden when it prints `adversarial` or `none` (which covers optional review), or prints nothing. If the gate later ends on an `owner` override because agy is unavailable, run harden before posting the override.
6. `ship-pr` — its Step A is the same simplify pass and finds nothing new after step 4. It runs `/commit`, opens the PR, reads `pnpm qa:review-tier` for the floor, satisfies that gate (§ 4), fixes findings, merges from the main repo, closes out the Linear issue and cleans up the worktree. Below the `independent` floor, the § 4 table still adds `pnpm qa:agy-review` by default for user-visible behavior changes. Run the `cleanup` skill afterwards when stale todos or other loose ends remain.

This is the canonical loop: implement → simplify → harden (unless agy reviews) → `ship-pr`. `ship-it` Step 3c applies the same harden rule for plan-driven work.

## 3. Bug / troubleshooting

1. **Root cause before any fix**, for every bug, test failure or unexpected behavior: reproduce it, gather evidence at each layer the data crosses, compare with a working path, then state one hypothesis and test it with the smallest change. Fix the cause, not the symptom; after three failed fixes, stop and question the design.
2. `debugging-patterns` — pattern lookup table (React, Zustand, Supabase, TypeScript) to use while gathering evidence, to quickly categorize the symptom.
3. **Seed-data / RBAC / config bugs specifically:** collapse the ceremony — go straight to gathering evidence across all layers at once. Query every related table in one batch: role table(s), permission/config table(s), join/link table(s) — for RBAC: `roles`, `permissions`, `role_permissions` together, before writing any `INSERT`.
4. **Value-sensitive bugs** (an enum string landing in a DB column, a key in a response object, a header in an HTTP call): write the `expect(...).toHaveBeenCalledWith(...)` assertion first, run it red, then fix — proves the wrong value, catches silent overwrites that visual inspection misses.
5. If it's production/staging actively misbehaving (not a local dev bug): use `incident-triage` instead — errors spiking, `/admin/health` red, high CPU, sign-in/scoring/payment failures, especially during a live show weekend.
6. After the fix: run the colocated test for the file you edited, then grep all callers by function name (not just filename) for anything else the behavior change touches.

## 4. Which review, when

> **Until the owner switches the gate to agy (MYK9-2392): Codex, not agy, is the `independent` gate for Claude-authored work.** Wherever this file says agy, read Codex: run `CODEX_REVIEW_LOG="$PWD/.logs/codex-review-$(git rev-parse HEAD).log" pnpm qa:codex-review --post > .logs/codex-review.log 2>&1; echo "EXIT=$?"` in place of `pnpm qa:agy-review --post`, read `.logs/codex-review.log` for the verdict, record `Codex rounds: M`, and if Codex is genuinely unavailable, follow the one outage order: try agy; if agy is also unavailable, a `fallback` review when the diff is eligible (below); otherwise wait or an owner override the maintainer authorizes. Delete this note when MYK9-2392 switches the gate.

| Situation                                                        | Use                                                                                                                                                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uncommitted working diff, pre-commit                             | `/code-review` (cleanup order: `/simplify` → `/harden` unless the floor is `independent`, § 2 → commit)                                                                   |
| Open GitHub PR                                                   | `/review`                                                                                                                                                                 |
| Shipping a branch or PR to `main`                                | `ship-pr` — runs the independent gate (agy for Claude-authored, Claude for Codex-authored) at Step 4, **before** merge; a same-harness subagent is never the gate         |
| Commits already on `main` / a finished phase, no PR              | `phase-review` skill                                                                                                                                                      |
| High-stakes or user-visible behavior change                      | Add `pnpm qa:agy-review` (non-Claude second opinion) — default ON for RLS/migrations/payment/auth/RBAC/gates/state/ranking/hook-shape changes                             |
| Whole-branch, multi-agent deep review                            | `/code-review ultra` (user-triggered, billed)                                                                                                                             |
| PR touches `package.json` / auth / RLS / migrations / list views | Also load `code-review-extensions` checklists (dependency, security, migration, performance sections)                                                                     |
| New/changed Supabase migration before `db push`                  | `migration-auditor` agent — checks missing GRANTs, missing RLS, O(N) policy anti-patterns, missing pre-queries, enum/CHECK mismatches                                     |
| Pre-launch or major release                                      | `security-audit` skill (full mode)                                                                                                                                        |
| Pre-pass or lens inside an orchestrated / `ship-pr` run          | The `sonnet` sub-agent `ship-pr` Step 4 names. Not `/code-review`: it fans out ~4 agents, which breaks the 3-heavy-job Mac cap, and it is never gate evidence (MYK9-1469) |
| Security pass on a diff                                          | `security-audit` skill (diff mode). Claude's built-in `/security-review` is not used: it duplicates this without the repo's RLS/grant/RPC traps                           |

Run the agy review **before** merging, not after — it's a gate, not a follow-up.

**Scrutiny scales with risk.** Run `pnpm qa:review-tier --base origin/main` to get the
floor before spending a review round — the same floor `scripts/qa/review-gate.ts`
refuses evidence below. Four tiers, weakest to strongest: `none` < `owner` <
`adversarial` < `independent`. Nobody types a `Review gate:` evidence line by hand;
`scripts/qa/post-review-gate.sh` is the only writer, for every tier it can write —
`agy`, `codex`, `claude`, `adversarial`, `none`, `owner`.

- **`independent`** — guardrails (`.github/`, `.claude/`, `.codex/`, `.agents/`,
  `.githooks/`, `scripts/qa/`, `playwright*.config.ts`, `CLAUDE.md`, `AGENTS.md`,
  `docs/agents/shared-rules.md`), auth/RBAC/permissions/roles directories, money
  (`stripe`/`payout`/`refund`/`checkout`/`payment` anywhere in the path), edge
  functions, `packages/replication`, and any `rls*`/`grant*`/`polic*` `.sql`/`.ts`
  file. The cross-harness gate above. `.githooks/` is listed for the LAUNCHER
  reason as much as the content one: `pre-push` is what invokes
  `scripts/qa/push-hold.ts` (itself `independent`), so a guard at `independent`
  reached through a launcher that is not is perfectly reviewed and trivially
  unreachable. When you add a guard, floor its entrypoint too.
  **Exemption (MYK9-1932):** a change to `scripts/qa/code-quality-ratchet.baseline.json`
  or `scripts/qa/em-dash-ratchet.baseline.json` that only lowers counts or removes entries
  does not raise the floor by itself (it falls to `adversarial`). The gate compares the
  file at the merge base and at the head SHA, fails closed, and any other baseline file or
  guardrail file in the same PR stays `independent`. Comment-only edits get no exemption.
- **`adversarial`** — app code, tests, dependency manifests, and an unrecognised path
  (fail safe, not fail cheap). Run at least two same-harness subagent reviews with
  distinct bug-finding lenses — prompts that say to _find bugs, not approve_ ("assume
  the author was overconfident"; "report only defects with a concrete failure
  scenario") — fix every finding, and post
  `<N> lenses, all findings addressed` with `<N>` >= 2 — and `<N>` must EQUAL the
  number of distinct lenses the body names, in both directions; the digit is a
  claim, the named lines are the record. A migration path requires
  `migration-auditor` as one of the two lenses, and `src/test/database/` must be
  green — and the lenses must be NAMED, not just counted: set
  `REVIEW_LENSES` (one lens name per line, 2 or more) so the poster emits one
  `Adversarial subagent review: <name>` body line per lens. The gate refuses
  adversarial evidence naming fewer than two, and on a migration diff refuses any
  set of lenses that does not include `migration-auditor` exactly — the rule used to
  be prose in a reason string that nothing enforced.
  **On #1536, two clean subagent rounds still missed a P1 that Codex caught** —
  this tier is real evidence, not a substitute for `independent`; do not reach for it
  just because it is cheaper.
- **`fallback` (MYK9-2922)** — a Claude review that stands in for the cross-harness
  gate when Codex AND agy have each failed (usage limit, outage), so docs and Playwright-config PRs
  need no owner override. Try Codex first; use this only after both attempts fail.
  It is the `adversarial` evidence (2+ named lenses, `<N> lenses, all findings
addressed`) plus `FALLBACK_REASON_TEXT="Codex unavailable — <why>; agy
unavailable — <why>"` and `DEFERRED_REVIEW=<ISSUE-ID>` for the Codex re-review,
  which the weekly deferred-review ledger tracks like an override. It is accepted
  only when EVERY changed file passes `fallbackEligible` (`review-tier.ts`), a short
  positive list: skill and command markdown under `.claude/`, `.codex/`, `.agents/`,
  `docs/agents/rules-reference.md`, and Playwright configs at the repo or an app root other than the ringside
  walk's (a skill's own `CLAUDE.md`/`AGENTS.md` is excluded, and both ends of a rename count). Nothing is inferred from names or directories (path rules cannot tell
  authorization code from the rest). Edge functions, app code, migrations, money,
  auth/RBAC, ringside and check-in surfaces, replication, `scripts/qa/`, `.github/`,
  `.githooks/`, hooks, settings, dependency manifests and the instruction files keep
  Codex, agy or an owner override; ordinary app code already passes on `adversarial`.
  A `fallback` withdrawal needs only a log with `[P*]` bullets.
- **Optional review** — the `Review gate` passes without review evidence for
  bounded low-risk diffs; all normal CI checks remain required. The eligible cases
  are docs-only changes; app-source diffs touching at most 3 files and 100 total
  added/deleted lines outside every independent path, where any test or test-support
  file (`*.test.*`, `*.spec.*`, `test/`, `__tests__/`, `__mocks__/`) is newly ADDED —
  editing, deleting or renaming an existing test needs review, because guard and
  contract tests live throughout app source and one `it.skip` disables them; and
  dependency-only diffs whose files are only workspace `package.json` files plus
  `pnpm-lock.yaml`, when the PR has the existing `dependencies` label AND every
  changed manifest differs from its merge-base version only in `dependencies`,
  `devDependencies`, `peerDependencies`, `optionalDependencies` or `pnpm.overrides`
  (a `scripts`, lifecycle-hook or other `pnpm` change needs review). An incomplete or truncated file
  list, a migration, or an independent path never qualifies. A current-head review
  that reports unaddressed findings still fails the gate. Reviewers may review any
  optional PR when it would add value.
- **`none`** — docs-only. No review comment is required; the gate succeeds
  automatically when the changed-file list is complete. The existing `none`
  attestation (`low-risk paths, CI green`) remains supported for explicit records.
  "Docs only" is a path rule, not a subject-matter one in reverse: a docs path whose
  NAME carries money or auth still floors higher (the money pattern has no directory
  anchor, so `docs/archive/stripe-notes.md` floors at `independent`). When a log IS
  supplied for `none` or `owner` it is hashed and quoted into the comment, and one
  carrying `[P*]` bullets is refused — the record may never assert less than the log
  shows.
- **`owner` override** — when the required harness is genuinely unavailable (usage
  limit, outage, auth failure — not merely slow or inconvenient), a repository OWNER
  or MEMBER may defer scrutiny rather than silently treat same-harness agents as
  equivalent. The override claims the SAME floor `qa:review-tier` printed for this
  branch; a mismatched claim is refused, by the poster and by the gate. Set
  `OVERRIDE_REASON` and `DEFERRED_REVIEW=<ISSUE-ID>` (uppercase prefix, e.g.
  `MYK9-523`) in the environment.

  `OVERRIDE_REASON` takes one of two shapes, because there are two honest reasons
  to defer: `"<harness> unavailable - <detail>"`, or `"convergence stop - <detail>"`
  for the case where the reviewer IS reachable and the convergence rule above says
  to stop the round anyway. Do not write "unavailable" to describe a convergence
  stop — a record that asserts more than what happened is the thing this whole gate
  exists to prevent. A convergence stop still owes the `Deferred re-review:` issue
  AND the restructure proposal.

  From an agent shell, a convergence stop posts only on the narrow everyday scope
  (`scripts/qa/agent-override-scope.ts`) or on the UI-only route
  (`scripts/qa/agent-override-ui.ts`, MYK9-3309): after three or more FINISHED
  Codex/agy findings rounds on distinct heads, the latest round is of this head,
  every finding in it is a P2 or P3 tagged `[ui]` by the reviewer, and every
  finished round on the PR wrote `Sensitive: none` for the code it read, on a PR whose files are app source, public
  assets or docs outside `docs/agents/`, and outside the hard guardrails
  (review-tier guardrail folders, ringside and check-in desk, offline data, guard
  test suites). File names are not matched: the reviewer's `Sensitive:` line rules
  out money, sign-in, security and the rest. Anything else needs the owner's typed
  words.

  Third route (`scripts/qa/agent-override-followup.ts`, MYK9-3347): after two or more
  finished rounds, when every open finding of the latest round is a P2 or P3 tagged
  `[ui]`, `[test]` or `[edge]` by the reviewer, every finished round wrote
  `Sensitive: none`, the files are the same everyday set, and the reason names the
  filed follow-ups (`convergence stop — follow-ups: MYK9-1, MYK9-2`: at least one
  distinct issue per finding, `DEFERRED_REVIEW` one of them).

  Both finding-tag routes also refuse when the latest round's coverage starts
  after the PR's merge base (a review run against a narrow `--base`), when any
  owner or collaborator comment on the PR was edited, or when one line carries
  two severity tags (MYK9-3311).

  Then run:

  ```bash
  bash scripts/qa/post-review-gate.sh "$PR" owner <base-sha> <head-sha> \
    "override, floor was independent" /dev/null
  ```

  which posts, pinned to the current head SHA:

  ```text
  Review gate: owner reviewed <base>..<head> — override, floor was independent
  Override reason: <harness> unavailable — <detail>
  Deferred re-review: MYK9-<n>
  ```

  (`override, floor was adversarial` when that is the real floor.) No review log is
  required for a clean `owner` post — scrutiny is deferred and tracked via
  `DEFERRED_REVIEW`, never skipped and never faked with a fabricated "no findings"
  log. Keep the PR a draft when nothing is time-pressured; when a maintainer
  authorizes the override, mark it ready so the status can be evaluated. Re-run the
  real gate at the deferred floor once the harness is available and close the tracked
  issue.

**`human-fallback` is retired (MYK9-532).** It was the pre-tier token the `owner`
override above replaces — the override is strictly stronger (it claims a floor,
records `Override reason:` and `Deferred re-review:`, none of which the old
token required). `scripts/qa/review-gate.ts` no longer parses a `human-fallback`
line as evidence at all; posting one is refused with a message naming the `owner`
override as the replacement. `post-review-gate.sh` never minted it, so nothing
that follows this playbook can regress.

- **A review survives a merge of the base branch (MYK9-3166).** The gate pins
  evidence to the head SHA, so merging `main` into a PR used to void a clean
  review even when the merge touched none of the PR's own files. Now
  `scripts/qa/review-gate-carry.ts` carries the nearest earlier review
  forward, and only when ALL of these hold: the head has no evidence of its own;
  every commit on the first-parent chain from the head back to the reviewed
  commit is a two-parent merge whose second parent is on the base branch (a
  commit of the PR's own, an octopus or a merge of another branch ends it, 15
  merges at most); what each merge brought in from the base AND the tree diff
  from the reviewed commit touch none of the PR's files (changed now, changed at
  the reviewed commit, or rename sources), so a conflict resolved by keeping the
  PR's side, a reviewed file replaced by the base's version, or an edit hidden in
  the merge all disqualify it; and every file list is complete (GitHub's compare
  lists at most 300 files, so a list that reaches 300 is refused). The head's
  own floor still applies. An `owner` override is never carried, but an owner
  withdrawal is, so it keeps blocking; a later withdrawal on the reviewed commit
  still wins; any GitHub error means no carry. Any push that is not such a merge
  needs a fresh review as before, except the allowance commits below.
- **A review also survives bundle allowance commits (MYK9-3308).** A commit
  of the PR's own may sit on that chain when every file it touches is a bundle
  allowance file (`apps/myk9show/scripts/bundle-allowances/MYK9-<n>.json`), not
  renamed and not deleted; the tree diff since the reviewed commit may touch a
  PR file only under the same rule. Tests, specs and walkthrough clips do not
  carry: three Codex rounds showed executable test code cannot be judged
  harmless from its diff. The status line says `carried from <sha>`.
- **Deferred re-review reconciliation (MYK9-533).** The `owner` override's
  `Deferred re-review: <ISSUE-ID>` line is validated by shape only at merge
  time (`[A-Z][A-Z0-9]*-\d+`), never checked to resolve — `MYK9-999999` parses
  fine. `scripts/qa/deferred-reviews.ts` runs weekly
  (`.github/workflows/deferred-reviews.yml`) rather than inline in the gate
  itself: the `Review gate` status is computed by a `pull_request_target`
  workflow with no Linear credential, and wiring a lookup into that path means
  either handing an untrusted PR's workflow run a `LINEAR_API_KEY` or letting a
  Linear outage silently pass every id — the same "outage reads as green"
  failure this repo has been bitten by before. The scheduled job instead lists
  every merged PR's accepted `owner` override, resolves each named id through
  Linear's GraphQL API, and exits 2 (loud, non-zero, never a silent pass) on a
  missing key or an unreachable API, exits 1 if any id does not resolve, and 0
  otherwise; it also writes the still-open deferrals to the run's job summary,
  so the debt is visible without anyone going looking for it. A **Canceled**
  Linear issue does NOT clear a deferral — the re-review was dropped, not done,
  so it lands in its own "dropped deferrals" summary section and exits 1;
  only **completed** clears. The job reads the repo-wide comment stream
  (`GET /repos/{owner}/{repo}/issues/comments?since=…`, ~19 requests per run)
  rather than walking every merged PR, and honours exactly one gate line per
  PR: the latest for the MERGED head, matching what `evaluateReviewGate`
  itself honoured, so a corrected override supersedes the typo it replaced.
  **A maintainer must add `LINEAR_API_KEY` as a repository
  secret before this job can ever pass** — that action is Richard's, not an
  agent's; until it exists every run fails loud by design rather than skipping
  quietly.

## 5. Database change

1. `bash scripts/supabase.sh migration list --remote` — check remote migration state before writing a new one (never assume local is authoritative).
2. If the migration references existing rows (permissions, roles, etc.), **query the target table first** to confirm the referenced values exist.
3. Every `CREATE TABLE public.<name>` needs explicit `GRANT`s to `anon`/`authenticated`/`service_role` — see the template in `CLAUDE.md` § "Database Migrations." Supabase no longer auto-exposes new public tables to the Data API.
4. Run migration commands from the worktree linked to Supabase, not the main repo.
5. Dispatch the `migration-auditor` agent before `db push`.
6. `db-push` skill (or `deploy` skill for the full deploy including edge functions/Vault secrets) to actually push.
7. Confirm live: check `bash scripts/supabase.sh migration list --remote` again post-push, or query the new table/column directly.

## 6. UX work

Read [`docs/INTENT.md`](INTENT.md) first — every UX change must preserve the target feeling for that role. Don't remove/change behavior behind an `// INTENT:` comment without explicit approval.

| Situation                                                                                                           | Use                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Deep-dive a single role's end-to-end journey, multi-viewport, persona-driven, regression-diffed against prior run   | `role-journey-ux-audit`                                      |
| General UX review of a page/feature — mental model, IA, affordances, cognitive load, state coverage, flow integrity | `UX-Audit` (6-pass, produces severity-rated findings doc)    |
| Navigation/routes/tabs feel fragmented, "why are there 3 places to do X"                                            | `UX-Audit --ia` (structural audit + phased remediation plan) |
| Real-browser walk of an existing feature, fixing bugs at the root cause mid-walk, leaves a Playwright spec behind   | `qa-feature`                                                 |
| Sweep for console/network errors after a refactor, before release                                                   | `audit-pages`                                                |

`role-journey-ux-audit` and `UX-Audit` overlap (both persona/6-pass style) — prefer `role-journey-ux-audit` when the ask names a specific role and wants viewport + regression diffing; use `UX-Audit` for a single page/feature review.

## 7. Docs-only change

**In scope for direct-to-`main`, no PR:**

- `docs/**/*.md` (including `docs/plans/`, `docs/superpowers/`, `docs/ux-audits/`, etc.)
- `apps/*/docs/**/*.md`
- Top-level tracking docs: `README.md`, `CONTEXT.md`, `DESIGN.md`, `PRODUCT.md`, `TECHNICAL_DEBT.md`, `DEFERRED-WORK.md`, `INTENT.md` (additions/clarifications only)
- `packages/*/README.md`, `supabase/functions/*/README.md`

**Out of scope — still needs a PR:** `CLAUDE.md`, `AGENTS.md`, `.claude/**`, `.github/**`, any commit that also touches non-doc files, deletions/rewrites of plans authored by others.

Flow: commit on `main` (or fast-forward a feature commit into `main`), push directly. Verify the commit's filelist matches the in-scope list before pushing — if anything outside it is staged, open a PR instead.

## 8. Session hygiene / wrapping up

1. `cleanup` skill — checks stale worktrees, uncommitted changes, unpushed migrations, stale todos.
2. Worktree + branch teardown order matters: **remove the worktree before `git branch -D`** (reverse order orphans the shell cwd or fails).
3. Defer worktree removal to the _final_ cleanup command if the current shell is inside that worktree.
4. Always run `gh pr merge` from the main repo directory, never from inside a feature worktree.
5. After a merge: `git checkout main && git pull --ff-only`, `git fetch --prune`, then `git branch --list <branch>` to check if the local survived (recent `gh` deletes both remote+local on `--delete-branch`; older versions/manual merges don't — use `git branch -D` in that case, not `-d`, since squash rewrites SHAs).
6. Update tracking after completing each task, not in a batch at the end: move the Linear issue (team **MyK9-platform**) to its new state. See CLAUDE.md § Workflow for when a finding also belongs in `docs/qa/findings.md` or `TECHNICAL_DEBT.md`.

---

## Common mistakes (pulled from project feedback memory)

- **Bash matcher no-cd-prefix**: `cd "..." && git branch -D ...` doesn't match a `Bash(git branch:*)` allow rule — bash already persists cwd between calls, drop the `cd`.
- **Merge is not deploy**: merging a PR never pushes migrations or deploys functions — verify with `bash scripts/supabase.sh migration list --remote` / `db push --remote` / `deploy` separately.
- **Stacked PR base-delete**: merging a stacked PR's base with `--delete-branch` closes the dependent PR — cherry-pick onto a fresh branch instead.
- **Review against git ref, not working tree**: when reviewing a PR, `git show origin/main:<file>` or the PR ref — not your local working tree, which may have drifted.
- **Rebuild package for app tests**: app vitest runs against a package's built `dist/` — rebuild with `pnpm --filter @myk9/<pkg> build` after editing a shared package, or tests silently run stale code.
- **Typecheck cache masks new files**: incremental `app.tsbuildinfo` can false-PASS after adding new files — clear the cache when auditing typecheck coverage.
- **Verify merged before audit**: `git log main | grep <sha>` before treating a branch as merged.
- **Grep docs before deletion**: code grep misses prose — `grep --include="*.md"` before deleting anything referenced in docs.
