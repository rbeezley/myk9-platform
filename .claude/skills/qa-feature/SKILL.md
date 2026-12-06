---
name: qa-feature
description: Use when the user wants a real-browser audit of an existing feature — "QA the clubs section", "walk the secretary journey", "audit dogs CRUD", `/qa-feature <area>`. Drives the live app with the harness's in-app Browser or playwright-cli, fixes bugs at the root cause mid-walk, and leaves behind a committed Playwright spec plus unit tests for any pure logic extracted.
---

# QA Feature

This file is shared by Claude Code and Codex (`.agents/skills/qa-feature` is a symlink to it).

Use when the user wants a real-browser audit of an existing feature — "QA the clubs section", "walk the secretary journey", "audit dogs CRUD", `/qa-feature <area>`. This skill drives the live app with the harness's in-app Browser (the Claude Code Browser pane or the Codex Browser) when available, or `playwright-cli` when that binary is callable. It finds bugs from real interaction, fixes them at the root cause, and leaves behind a committed Playwright spec plus unit tests for any pure logic extracted along the way.

This is the engine for **Phase 2 — Walk the Golden Paths** (see `docs/plans/strategy/2026-04-11-north-star-fall-2026.md`). Every role-journey audit should run through this skill so the pattern stays consistent and the artifacts compound.

Before starting, read:

- `docs/INTENT.md` for the target role feeling.
- `docs/qa/assets.md` for current QA assets and suite commands.
- `docs/qa/e2e-suite-map.md` before adding or choosing Playwright specs.
- `docs/qa/findings.md` so confirmed findings use the shared template.

## Trigger Phrases

- "QA <area>", "audit <area>", "walk <role>'s journey through <area>"
- "test the <area> UI end-to-end"
- `/qa-feature <area>`

## Inputs

Before starting, establish:

- **Area** — which feature/page (e.g. `clubs`, `dogs`, `entries → check-in`).
- **Role** — `admin` / `secretary` / `user` / `judge`. Default `admin` only if the user doesn't say. Phase 2 work usually wants `secretary` or `user`.
- **Scope of CRUD** — which create/edit/delete operations to exercise. Default: every visible action.
- **Persistence rule** — which entities to leave behind in the DB vs. clean up. Default: create 2–3 with timestamped names, delete only one.

If any of these are unclear, ask once before recording.

Routes by role: `apps/myk9show/src/features/admin-help/data/pageDirectory.ts` (pages, roles, status). User outcomes by route: `docs/user-guides/workflow-source-map.md`.

## Workflow

### Step 0 — Pre-flight

```bash
# Fresh worktrees do not carry gitignored dependencies. If Vite is missing,
# bootstrap before starting the dev server.
if [ ! -x apps/myk9show/node_modules/.bin/vite ]; then
  bash scripts/bootstrap-worktree.sh
fi
if [ ! -x apps/myk9show/node_modules/.bin/vite ]; then
  echo "Missing apps/myk9show/node_modules/.bin/vite after bootstrap"
  exit 1
fi

# Dev server on :5173
curl -sf http://localhost:5173 >/dev/null || echo "NOT_RUNNING"
# If not running:
pnpm dev:show &
# Wait for it to bind
until curl -sf http://localhost:5173 >/dev/null; do sleep 1; done
```

Confirm the linked Supabase project matches the dev DB. Real-bug fixes that touch RLS will write a migration — that needs `supabase db push` later, which is a shared-system write and requires user confirmation.

### Step 1 — Sign in

Use the harness's in-app Browser for local app recording when it is available. If the Browser plugin is not available but `playwright-cli` is callable, use `playwright-cli` for the recording session instead.

Do not use the Playwright MCP/test driver from the monorepo root for this live walk. The root config has dependency/version coupling that can fail before the app is even opened; this workflow records with Browser/`playwright-cli`, then writes and runs the project Playwright spec from `apps/myk9show`.

Accounts and the sign-in flow are canonical in the `audit-pages` skill (§ Setup): the `@myk9t.com` role accounts, passwords from `.env.local` (never typed into reports or commands you paste back), and the **two-step** form — the password field does not exist until you submit the email step.

`playwright-cli` flow:

The passwords are in `apps/myk9show/.env.local`, which the shell does not load on its own. Export it in the same command as the fill, and name the role's real variable — `E2E_SECRETARY_PASSWORD`, `E2E_JUDGE_PASSWORD`, `E2E_ADMIN_PASSWORD`, `E2E_DEMO_EXHIBITOR_PASSWORD` or `E2E_CLUB_ADMIN_PASSWORD` (secretary shown):

```bash
playwright-cli open http://localhost:5173/sign-in
playwright-cli fill <credential-input-ref> "secretary@myk9t.com"
playwright-cli click <continue-button-ref>      # reveals the password step in place
playwright-cli snapshot                          # get the password-input ref
(set -a; . apps/myk9show/.env.local; set +a; playwright-cli fill <password-input-ref> "$E2E_SECRETARY_PASSWORD")
playwright-cli click <sign-in-button-ref>
playwright-cli snapshot                          # confirm you left /sign-in
```

With `playwright-cli`, optionally save storage state so you can resume mid-recording without re-typing credentials:

```bash
playwright-cli state-save .playwright-cli/<role>-state.json
```

**Note:** the saved state contains a Supabase JWT that typically expires in 1 hour. Long recording sessions will start hitting 401s — re-sign-in if that happens. The committed spec re-signs-in fresh per `test.beforeEach`, so the storage-state file is recording-only convenience, never a CI artifact.

### Step 2 — Record the walk

Walk every visible feature in the area, snapshot after each meaningful interaction. Recommended order:

1. **List/browse** — load, search, filter chips, view toggle, clear filters
2. **Create** — at least 2 entities with timestamped names, plus one validation-failure attempt
3. **Detail** — visit each tab, exercise inline actions, dropdown menus
4. **Edit** — change fields, save; change fields, cancel
5. **Delete** — confirmation cancel path, then confirmation accept path on ONE entity

After every step, inspect the browser console and failed network requests. In Browser, use the available console/network inspection affordances. In `playwright-cli`, run:

```bash
playwright-cli console        # JS errors → app bug
playwright-cli network        # failed API calls → app bug or RLS denial
```

### Step 3 — Classify findings as you go

For each unexpected behavior, decide before continuing:

| Symptom                                                | Class                                        | Action                               |
| ------------------------------------------------------ | -------------------------------------------- | ------------------------------------ |
| Locator not found, wrong field                         | Script bug                                   | Adjust the recording, keep going     |
| Action visible but silently fails (4xx/5xx in network) | App bug — usually RLS / missing role gate    | **Fix the source** before continuing |
| UI shows the wrong state after a save                  | App bug — missing invalidation / stale cache | Fix in source                        |
| Console error on page load                             | App bug                                      | Fix in source                        |

Use the finding patterns from `docs/qa/findings.md` when logging app bugs. Every confirmed app bug needs a finding entry unless it is fixed immediately and fully covered by a focused test in the same change.

When the bug is one an earlier check should have caught (a prior walk, an existing spec), also apply "Escaped bugs" in `docs/agents/issue-tracker.md`: the class-level check goes in the area spec (Step 5, per `docs/qa/e2e-suite-map.md`), as a new walk step in this skill, or as a wider viewport/browser/role matrix, not only a test pinned to this instance.

Don't queue app bugs for later — fixing mid-walk is the whole point. Each fix gets a real commit; don't mash them into one.

### Silent action checklist

For every visible save, submit, delete, assign, invite, upload, import, or checkout action:

1. Confirm the click reaches the intended handler.
2. Trace every early `return` before the mutation or navigation.
3. Confirm each blocked path shows visible validation, disabled-state explanation, or user feedback.
4. Confirm loading, success, and failure states are visible and calm.
5. Confirm React Query/Zustand invalidation or local state update makes the saved result visible without reload.
6. Check console and network output for swallowed errors, 4xx/5xx responses, and RLS/UI mismatches.
7. Log durable issues in `docs/qa/findings.md` with the reusable template.

### Step 4 — Fix root causes, not symptoms

For role-gate bugs (Add button visible to a user the RLS will reject, etc.):

1. Read the relevant RLS policy in `supabase/migrations/` to find the source of truth
2. Gate the UI to **match** the policy, never to lie about it
3. If the RLS itself is wrong, fix it with a migration — number it via `bash scripts/supabase.sh migration list --remote` against the linked project, never reuse a number

For permission logic that lives in a hook: extract a pure helper (e.g. `computeXPermissions`), put it in a sibling file, write vitest unit tests for it. The unit tests run in CI even when the e2e env vars aren't set, so coverage compounds.

### Step 5 — Write the spec

Target file: `apps/myk9show/src/test/e2e/entities/<area>UI.spec.ts`. Conventions (match the pattern from `clubsUI.spec.ts` shipped in PR #88):

- Check `docs/qa/e2e-suite-map.md` first. If a relevant spec exists, extend it instead of creating a duplicate.
- Any new or changed Playwright spec must have a suite category: `pr-smoke`, `nightly`, `feature-audit`, `manual-debug`, or `candidate-delete`.
- Most feature-walk specs should be `feature-audit` until proven fast and stable enough for `pr-smoke`.
- Define local `signIn(page, email, password)` plus thin `signInAs<Role>(page)` wrappers near the top of the spec, importing credentials (`SECRETARY_EMAIL`, `ADMIN_EMAIL`, etc.) from `apps/myk9show/src/test/e2e/helpers/testUsers.ts`. Do **not** invent a `TestSetup.signIn(role)` — no such helper exists today.
- Sign in inside each `test()` (or in a `test.beforeEach`), not `test.beforeAll`. Playwright's parallel workers each get a fresh page; `beforeAll` doesn't share auth across them. The clubs spec sign-ins per test for this reason.
- One `describe` per UI surface (Browse, Create, Detail, Edit, Delete)
- Timestamped entity names: `` `E2E <Area> A ${Date.now()}` ``
- **No `waitForTimeout`.** Always `waitForResponse` against the relevant `/rest/v1/<table>` POST/PATCH/DELETE, or `waitForURL` for navigation
- Document any RLS / migration assumption in a top-of-file comment with the migration number

### Step 6 — Run it

```bash
cd apps/myk9show && pnpm test:e2e <area>UI.spec.ts
```

Iterate until green. If a step fails:

- **Locator drift:** regenerate from a fresh Browser snapshot or `playwright-cli snapshot`
- **Timing:** swap the wait for a `waitForResponse` on the actual XHR
- **App regression:** classify as Step 3 and fix at the source

Cap: 5 iterations. Stop and report if not green by then.

### Step 7 — Unit tests

For any pure helper extracted in Step 4, write a `*.test.ts` next to it. Run:

```bash
cd apps/myk9show && npx vitest run src/path/to/helper.test.ts
```

All cases must pass before commit.

### Step 8 — Hand off to ship-pr

Once spec + unit tests are green, invoke `/ship-pr`. The ship-pr workflow handles simplify → commit → PR → independent review gate → merge → cleanup. Don't reinvent it here.

## Output Artifacts

A successful run produces:

1. A committed `*.spec.ts` under `apps/myk9show/src/test/e2e/entities/`
2. Zero or more sibling `*.test.ts` for extracted pure helpers
3. Zero or more source-code fixes for app bugs found during the walk (each its own commit when feasible)
4. Zero or one new RLS migration (if a real policy gap was found)
5. Finding entries in `docs/qa/findings.md` for confirmed durable issues, with proof commands filled in before closing
6. An updated `docs/qa/e2e-suite-map.md` entry for any new, renamed, or reclassified spec
7. A PR description that lists: bugs found, files touched, migration number (if any), suite category, and a checkbox for the user to apply the migration to staging

## Rules

- **Never skip an app bug to keep the recording flowing.** A spec that passes against a buggy app codifies the bug.
- **Never use `waitForTimeout` in the committed spec.** It's a flake factory. The recording session can use it, the spec cannot.
- **Never reuse a migration number.** Always run `bash scripts/supabase.sh migration list --remote` against the linked project before picking one.
- **Never commit `.playwright-cli/` artifacts.** It's gitignored; storage state for a role belongs in CI secrets, not the repo.
- **Never run `supabase db push` without explicit confirmation** (per the Auto Mode rule for shared-system writes in `CLAUDE.md` / `AGENTS.md`).
- **Don't wander.** If you spot a bug outside the area being audited, flag it for a separate session (Claude Code: a `spawn_task` chip; Codex: a Linear issue via `todo-add`); don't fix it in this PR. Phase 2 has a "no wandering" rule for a reason.

## When NOT to Use

- Greenfield throwaway prototypes — use Browser or `playwright-cli` directly without the spec/unit-test ceremony
- Pure-logic refactors with no UI surface — vitest unit tests are enough
- One-off "does this button work" checks — just open the browser

## Related Skills / Agents

- The harness's in-app Browser — preferred recording tool for local app walks
- `playwright-cli` — fallback recording tool used in Steps 1–3 when callable
- `playwright-test-healer` agent — dispatch when an existing spec starts flaking after merge
- `playwright-test-generator` agent — alternative path if the user wants the spec generated from a structured plan rather than a free-form recording
- `ship-pr` — handoff target in Step 8
- `simplify`, `commit` — invoked by ship-pr, not directly here
