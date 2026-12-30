# Standing approvals

While myK9 has no real club, the owner pre-approves two routine shared-system actions so agents stop asking for go-aheads they always get (MYK9-1485, owner decision 2026-10-29; design in [`docs/archive/plan-standing-approvals.md`](../archive/plan-standing-approvals.md)).

**Read this file fresh before every shared-system write.** Never rely on a copy you read earlier in the session; the switch below may have changed.

## The switch

`pnpm qa:prelaunch-tripwire` parses this block. Keep exactly one block, with exactly this shape.

```standing-approvals
status: ACTIVE
test-clubs:
  - f8f9c772-3b83-416b-8ff3-688124fc5602
  - dededede-0000-0000-0000-000000000001
  - dededede-0000-0000-0000-000000000002
  - 6bcee681-0956-4268-b990-5771ecc3291d
  - a14b6802-b79b-4f09-9762-391cea030b4b
  - 2f8bc946-0b7e-4a21-801a-70f82e3474c8
  - 969790c7-f3bc-4168-ac69-df9a0d832cf4
  - c0b246b7-6e01-4a14-adbe-d4866981aa71
  - 15bb0bae-fccd-465b-80db-c0018da97ead
  - 4d1813c0-0994-4c74-b567-cf210c720585
  - 9159e460-0edb-4d60-9fa2-2151d44bea30
  - 73406ba3-e675-4e16-9799-489e75a3bc43
  - 4b3f145d-b7d0-4983-9367-6dc29d92eb03
  - fbd2d6a4-9279-4238-8bbb-d0b22fec47f3
  - e396937c-25e4-41a4-96a5-5a724e62c837
  - bb03a8c8-3736-41e2-9e44-50468caef0bc
  - fc6c566c-3e76-4ec8-9776-e19357a4baae
  - 56f8fe86-02ac-466f-b858-24340c66bb4e
  - a4b8bfb6-2908-426a-b8cb-ecb81231cf3f
  - 2b6a431a-62ea-498b-aab3-e78e65d640e3
  - 5b8145d0-7d21-4114-8c78-417b7d75f22b
  - ad7ff84c-7eed-4c22-8ca6-28f7170a341a
```

- `status:` is `ACTIVE` (before launch: everything below), `LAUNCHED` (after the first real club: merges only, see "After launch") or `OFF` (ask for everything, as the shared rules say).
- `test-clubs:` lists every `public.clubs` id that the owner has confirmed is a test club. These were captured on 2026-10-29: Darboshea Tervuren Club, Heartland Scent Work Club, Prairie Trail Dog Sports Club, WALK TEST club, Tulsa Agility Club (the Oct 10 test show), American Bloodhound Club, and five soft-deleted test or disposable clubs. Added 2026-11-01 at the owner's request: MYK9-639 TEST 20261101 and MYK9-1393 TEST 20261101, synthetic fixtures Codex created for the MYK9-639 and MYK9-1393 Stripe Connect test-mode rehearsals. Added 2026-11-16 at the owner's request: myK9 Test Club 2046, created by the MYK9-2046 request-a-club browser walk and marked `is_demo`. Added 2026-11-26 at the owner's request: Throw Away Club, a test club created that afternoon (MYK9-2468). Added 2026-11-30 at the owner's request: Walkthrough Practice Club, created by the owner for the MYK9-2638 production walk of the mock-show script. Added 2026-12-04 at the owner's request: 2749 Throwaway Club, created and soft-deleted by the owner in the MYK9-2749 walk. Added 2026-12-06 at the owner's request: a test club found by the pre-launch tripwire during the MYK9-2817 merge; the owner confirmed it is a test club. Added 2026-12-10 at the owner's request: Laura's Club (Topeka's practice club, MYK9-2614), marked `is_demo`. Added 2026-12-11 at the owner's request: MYK9-2891 TEST 20261211 and MYK9-2891 TEST B 20261211, two throwaway clubs created for the MYK9-2891 Stripe setup walk (one per EIN answer).
- A club that is not on the list stops every pre-approved action. If it is another test club, a person adds its id here in a PR. If it is a real club, launch (below).
- Anyone who creates a club on the live database for a test says so on the issue before submitting, and in the same sitting either opens the PR that lists its id or removes it. Only live clubs count: removing a club (soft delete) clears the stop (owner, 2026-12-04, MYK9-2767, which reverses MYK9-2626).

## Pre-approved actions

Only while `status: ACTIVE`, and only after the tripwire exits 0 in the same session, right before the action: `source supabase/.env && PGPASSWORD="$SUPABASE_DB_PASSWORD" pnpm qa:prelaunch-tripwire` (a merge runs it as `pnpm qa:prelaunch-tripwire --merge --pr <n>`, below). The plain command also refuses while `origin/main` carries a migration the database lacks, because `db push` is never pre-approved and a frontend must not ship ahead of its schema (MYK9-1527); `--merge` skips that check since a merge may precede its push, but says so out loud instead: when the PR adds a file under `supabase/migrations/` it prints "this merge adds migration <version>: every pre-approved Deploy myK9Show waits on supabase db push until it is applied" and exits 4 (MYK9-2662). Exits 1, 2 and 4 all mean: do not run it. Park it instead (see "When something needs the owner"); for exit 4 that is `needs:operator`, unless the PR's required checks and review gate are green, in which case the session may pass `--accept-migration-hold` (owner, 2026-12-18; see "Migration merges"). `--merge` runs from the main checkout, which cannot see the PR, so always pass `--pr <n>`; without it on `main` the tripwire exits 2 (it cannot see the PR's migrations).

| Action                                                                                                                                                                | Also required                                                                                                                                                                                                                                                                                                                                                                                          | Record it leaves                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Merge a PR now: `gh pr merge <n> --squash --match-head-commit <sha>` (never `--auto`), run from the main checkout in one command with the tripwire (`ship-pr` Step 5) | The tripwire run as `pnpm qa:prelaunch-tripwire --merge --pr <n>` (exit 4: the PR adds a migration; hold it with `needs:operator` unless every required check and the review gate are green, then merge as in "Migration merges" below); every required check green on the head that merges, including the review gate (`watch-pr-checks.sh` exit 0, or exit 5 after reading the non-required failure) | Closeout comment on the Linear issue naming the merged SHA                                                |
| Run Deploy myK9Show: `gh workflow run deploy-myk9show.yml`                                                                                                            | The plain tripwire (it also stops on an unapplied migration on `main`); the workflow builds the newest `main` commit with green CI and itself refuses a commit whose migrations are unapplied (`scripts/qa/deploy-migration-guard.ts`)                                                                                                                                                                 | A comment on each `MYK9-<n>` issue whose commits the deploy ships, naming the run and the deployed commit |

Pre-approval removes the question, not the checks: the review gate, required CI and "merge is not deploy" evidence all still apply.

## Review runs (MYK9-3166, owner 2026-12-17)

Threads start independent reviews themselves, without the owner's typed words, so a green PR is not left waiting for a go-ahead. This one is not tied to `status:` above, because a review only reads the diff and writes the evidence comment.

**Pre-approved:**

- `pnpm qa:codex-review --post` and `pnpm qa:agy-review --post` (no PR argument; the wrapper takes the PR from the branch checked out in the review worktree) for a PR in this repo, started from a FRESH Remote Control session on the Mac.
- The evidence post that run makes from its OWN log: `bash scripts/qa/post-review-gate.sh <pr> codex|agy|adversarial <base-sha> <head-sha> "<verdict>" <log>`. Which reviewer is the default stays as the owner last said (everyday PRs agy; money, security, migrations and large diffs Codex; PLAYBOOK § 4).

**Conditions:** at most two review runs on the Mac at once (`pgrep -fl 'codex|agy'`, wait if two are running); no builds, test suites or Playwright on the Mac; remove each review worktree right after its post; a rate-limited reviewer is reported to the owner, never retried in a loop.

**Still needs the owner's typed words in the thread:** an `owner` override (including `convergence stop`, except the narrow everyday scope in `scripts/qa/agent-override-scope.ts` the UI-only route in `scripts/qa/agent-override-ui.ts`, and the filed-follow-ups route in `scripts/qa/agent-override-followup.ts`), a `fallback` or `none` post, `--withdraw`, rewriting or editing a review log, `supabase db push`, `supabase functions deploy`, and Deploy myK9Show outside the table above.

Auto mode does **not** read `autoMode` from a repo's `.claude/settings.json` or `.claude/settings.local.json` ([docs](https://code.claude.com/docs/en/auto-mode-config)), so the entries checked in here are inactive. An allow rule takes effect only in the owner's `~/.claude/settings.json`, which the owner edits.

## Migration merges (owner, 2026-12-18)

A PR that adds a migration may be merged with `pnpm qa:prelaunch-tripwire --merge --pr <n> --accept-migration-hold` once every required check and the review gate are green on the head. A merge changes no live schema, and the deploy migration guard and the plain tripwire still stop a front end from shipping ahead of an unapplied migration. It needs no typed words. `supabase db push` and `supabase functions deploy` stay with the owner's typed words.

## Auto-merge (MYK9-3173, owner 2026-12-17)

An everyday PR may be armed to merge itself the moment the review gate and CI are green on its current head. `main` requires Quality Checks, Test, Build, A11y smoke, E2E PR Smoke, `proof` (scoring and paperwork) and Review gate, and the repo allows auto-merge, so GitHub does the merge; a new push moves the head, turns the gate red, and the PR waits again.

- **Arm it:** `pnpm qa:auto-merge --pr <n>` (`--dry-run` to only check). It runs from any session, cloud or Mac, right after the PR is ready for review. It refuses, and the PR keeps the manual merge path with the tripwire, when standing approvals are `OFF`, the PR is a draft or carries the `no-auto-merge` label, the base is not `main`, or any file is outside the everyday allowlist (`docs/user-guides/`, app `styles/` and `assets/`, `public/`; widened folder by folder by the owner, never by keyword) or is on a money, migration, security, authorization, ringside or review-tooling path (`scripts/qa/auto-merge.ts`). `.github/workflows/auto-merge-guard.yml` re-checks an armed PR on every push, label or base change and disarms it when it stops qualifying or the check cannot decide. Flipping `status:` to `OFF` does not disarm PRs already armed; turning off repo auto-merge (below) does.
- **Not covered:** the tripwire's live-database checks (Stripe mode, unknown clubs) cannot run in GitHub. They only guard `ACTIVE`; under `LAUNCHED` merges stay pre-approved and nothing on the everyday allowlist is live on merge. To stop armed PRs, turn off Settings → General → "Allow auto-merge". `--auto` through `gh pr merge` stays forbidden on the Mac; `qa:auto-merge` arms through GitHub's `enablePullRequestAutoMerge` mutation (falling back to the REST route cloud sessions offer).
- **Still the owner's typed words:** everything in the list above. A PR this script refused with a migration merges by hand under "Migration merges".

## Never pre-approved

- Anything that moves real money or changes Stripe mode, including the live cutover (MYK9-11) and refunds.
- `supabase functions deploy`. It uploads local files over live code, so an unattended deploy could ship unmerged code or overwrite a live-only change (Codex review of PR #3393); the `deploy` skill and `cleanup` § 8 comparison stay with a person.
- `supabase db push`. Every push needs the owner's go-ahead: no scan of arbitrary SQL can promise a migration keeps data (Codex review of PR #3393).
- Permanently deleting data, accounts or users.
- `git push --force`, and any push to `main` other than the docs-only exception.
- Vercel or Supabase project settings and secrets; Linear team settings and label definitions.
- Product and UX decisions.
- Any action the tripwire stopped.

## When something needs the owner

File or update the Linear issue with `needs:decision` (a choice) or `needs:operator` (something only the owner can do), with the question, a recommendation and the evidence, so it shows in the "Owner actions" view. Then carry on with other work. In an interactive session, say in one line that you parked it and link the issue. If the parked item blocks your only task, apply the hold rule in [`issue-tracker.md`](issue-tracker.md) § Dispositions and holds and end the run.

## After launch: `status: LAUNCHED` (MYK9-3655, owner 2026-12-27)

A merge changes nothing on the live site, so reviewed merges stay pre-approved after launch and deploying is where the owner decides.

| Action                                                  | Under `LAUNCHED`                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Merge a green, reviewed PR                              | Pre-approved: `pnpm qa:prelaunch-tripwire --merge --pr <n>` then the merge, as above. Real clubs and Stripe live mode no longer stop it. |
| A merge that is live on merge                           | The owner's OK. The tripwire exits 1 and names the files.                                                                                |
| Deploy myK9Show                                         | The owner's OK, every time. The plain tripwire exits 1.                                                                                  |
| `supabase db push`, `supabase functions deploy`         | The owner's typed words, as before.                                                                                                      |
| Auto-merge (`qa:auto-merge`), migration merges, reviews | As above.                                                                                                                                |

**Live on merge** means the support bot and the database export jobs: their scheduled workflows run from `main` against the live project. The list is `scripts/qa/live-on-merge.ts`, and its test fails when such a job runs a file the list misses. It does not cover what `pnpm install` brings those jobs (dependencies and install hooks).

The show freezes (MYK9-3239) and, once built, the development-site-first order and weekend rule (MYK9-44) apply on top. A deploy ships everything merged before it.

### Switching at launch

When the first real club arrives, or before Stripe goes live:

1. In a PR, set `status: LAUNCHED`. The tripwire still reads `ACTIVE` on `main` then, so the owner merges this one.
2. In the same PR, change `autoMode.allow` in `.claude/settings.json`: the two merge entries read "`ACTIVE` or `LAUNCHED`", and the deploy entry is removed. Ask the owner to do the same in `~/.claude/settings.json`.
3. Update the "Pre-launch no users" memory note.

## Turning everything off

1. **First**, turn off Settings → General → "Allow auto-merge" on the repo. This is the only step that stops PRs already armed; it comes before anything else.
2. In a PR, set `status: OFF`.
3. In the same PR, remove the standing-approval entries from `autoMode.allow` in `.claude/settings.json`, and ask the owner to remove them from `~/.claude/settings.json`.
