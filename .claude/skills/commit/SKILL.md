---
name: commit
description: Use when the user wants to commit changes, push to GitHub, save work, run git commit, or invokes /commit. Picks a risk-appropriate validation level, runs the scoped tests, commits with a conventional message, and pushes.
---

# Commit and Push

This skill should be used when the user wants to commit changes, push to GitHub, or asks to "save my work" or "commit this".

This file is shared by Claude Code and Codex (`.agents/skills/commit` is a symlink to it). Merging a PR is **not** part of this skill — that is `/ship-pr`, which owns the review gate, the merge, and the cleanup order.

## Trigger Phrases

- "commit this", "commit my changes", "push to GitHub"
- "save my work", "git commit", "commit and push"
- `/commit`

## Workflow

### Step 0: In-flight check — is someone already doing this?

```bash
pnpm qa:inflight            # exit 1 if an open PR, another worktree (even uncommitted), or a recent unmerged local branch touches the paths; refs older than 3 days are counted as inventory and --verbose expands them
# Before ANY work exists, name the paths you intend to touch — with nothing to check it exits 2, not 0:
# pnpm qa:inflight apps/myk9show/src/features/entries .claude/skills/ship-pr
```

Stop on a hit and coordinate: read the named PR or branch, and either take over that work, rebase onto it, or drop yours. Then the two checks the script cannot do from a shell: Linear issues **In Progress** that name these paths, and (Claude Code) `list_sessions` for another session on the same area. On 2026-09-05 #2062 was open for 43 minutes before #2064 started on the same directories; both then paid a dozen review rounds.

### Step 1: Choose Validation Level

Classify the change before running checks. Use `git diff --name-only` and `git diff --stat`. If unsure, choose the higher level.

- **Micro review follow-up**: comments/docs, test-only changes, helper tests, copy tweaks, or a very small review nit that does not alter production behavior.
- **Low-risk focused change**: ≤3 production source files in one app/module, no DB/auth/payment/offline/cross-app behavior.
- **High-risk change**: shared helpers used across modules, entry submission, payment, auth/RLS, database migrations, offline/replication, cross-app changes, or >3 production source files.

### Step 1a: Quality Checks

Run the narrowest checks that match the level.

**Micro review follow-up** — related tests only (Step 1b, focused). Skip local typecheck/lint unless production TypeScript changed; if it did, run the app-local typecheck:

```bash
pnpm --filter @myk9/show typecheck:app
```

Never `-p tsconfig.json` — that file is solution-style and typechecks nothing while exiting 0.

**Low-risk focused change** — app-local typecheck and lint:

```bash
pnpm --filter @myk9/show typecheck
pnpm --filter @myk9/show lint
```

**High-risk change** — the full gates, redirected so the real exit status is visible (a pipe through `tail`/`grep` reports the filter's exit code). Logs go to `.logs/` at the worktree root — gitignored and per-worktree, so two sessions never write the same file (`/tmp/suite.log` did exactly that on 2026-09-06). Anchor the path to the root and create it, because the test commands below `cd` into `apps/myk9show`:

```bash
LOGS="$(git rev-parse --show-toplevel)/.logs"; mkdir -p "$LOGS"   # root-anchored: later commands cd into apps/myk9show
pnpm typecheck > "$LOGS/typecheck.log" 2>&1; echo "EXIT=$?"
pnpm lint > "$LOGS/lint.log" 2>&1; echo "EXIT=$?"
```

If the change ADDS lines to an existing file, also run `pnpm qa:code-quality-ratchet` from the worktree — CI's Quality Checks job runs it and nothing in typecheck, lint, or the test suite approximates it.

**Handling failures:**

1. Check whether each failure is in a file the current commit touches (use `git diff --name-only` against staged + unstaged).
2. **If the failure is in a file this commit modifies** → fix it and re-run. Max 5 fix iterations; stop and report if still failing.
3. **If the failure is in a file this commit does NOT modify** (pre-existing breakage on main) → STOP. Do not silently fix it. Report the pre-existing failure to the user and ask whether to (a) bundle the drive-by fix into this commit, (b) commit only the intended changes as a separate commit first and file the pre-existing issue for later, or (c) abort. Drive-by fixes bloat commits and dilute commit purpose — the user decides, not the skill.

### Step 1b: Run Tests

For **micro** follow-ups, run only the focused tests the change touches and let CI provide the broad signal after push.

**Never run the whole app suite locally** (owner, 2026-12-22). CI runs all of it, shuffled, on every non-draft PR, so a local run tests the same thing twice. Locally run related tests, typecheck and lint.

For **low-risk** and **high-risk** changes, pick related tests in two passes: **path-based additions first**, then **the related run**. The additions exist because `vitest related` follows imports only.

List changed source files (excluding test files AND prose/data files that have no executable surface):

```bash
PROSE='\.(md|mdx|txt|css|scss|snap)$|^docs/|/(i18n|locales|fixtures|__fixtures__|__snapshots__)/|^(pnpm-lock\.yaml|package-lock\.json)$'
TESTS='\.(test|spec)\.(ts|tsx|js|jsx)$'

CHANGED=$(git diff --name-only HEAD | grep -vE "$TESTS" | grep -vE "$PROSE")
```

If `CHANGED` is empty (the diff is entirely prose, test edits, or low-stakes data), skip Step 1b with a logged note: "docs/data-only diff, no test run needed."

#### Pass 1: Path-based additions

Walk `$CHANGED`. Every match adds to the run; multiple matches combine.

| Path pattern             | Also run                                                                                    | Why                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/*/src/**`      | The package's suite AND the app tests that use the changed export (find them by name)       | `related` cannot follow the app into a built `dist`. Rebuild first (`pnpm --filter @myk9/<pkg> build`); `pnpm qa:dist-fresh` fails if any is stale.           |
| `supabase/migrations/**` | `apps/myk9show/src/test/database/` contract suite AND tests naming the changed table or RPC | Schema changes break queries silently. Behavioral SQL tests run only in CI (no local container runtime), so registering one is not the same as having run it. |
| `supabase/functions/**`  | The function's tests AND the tests of client code that calls it                             | Edge functions are an API boundary. A new edge-function test must be registered in BOTH `vitest.config.ts` `include` and `tsconfig.edge-tests.json`.          |

#### Pass 2: Related tests

Give `vitest related` the changed app source files (paths relative to `apps/myk9show`); it runs every test file that imports them, directly or not:

```bash
LOGS="$(git rev-parse --show-toplevel)/.logs"; mkdir -p "$LOGS"
cd "$(git rev-parse --show-toplevel)/apps/myk9show" && pnpm vitest related <changed files> --run > "$LOGS/related.log" 2>&1; echo "EXIT=$?"
grep -E '^ (Test Files|Tests) ' "$LOGS/related.log"
```

Config changes (`vite.config.*`, `tsconfig*.json`, root `*.config.*`) have no importers: typecheck and lint locally and let CI run the suite.

**If no related test files exist** for a changed source file — do NOT silently skip. Log it as a visible coverage gap before proceeding:

```
Coverage gap: 2 of 3 changed source files have no related test:
  - apps/myk9show/src/components/widgets/NewWidget.tsx
  - apps/myk9show/src/utils/formatter.ts
Commit will proceed without test coverage for these files.
```

Don't create new tests during a commit — but surface the gap so the user can decide whether to add tests in a follow-up.

For UI/state bugs, prefer extracting pure state helpers and testing those directly when the component harness is slow or flaky — but keep at least one test on the real caller when the fix adds a field a projection could drop (a unit test on the pure function cannot see a last-hop `.map(...)` that discards it).

#### Shuffled runs for any test you added or touched

CI runs vitest with `--sequence.shuffle`; local runs do not. Before pushing a new or changed test, shuffle it with the files that share its module. `pnpm test --sequence.shuffle` never reaches vitest (pnpm claims the flag).

- **1 shuffled related run**, always: `pnpm vitest related <module> --run --sequence.shuffle`.
- **10 runs** when the change adds or touches a module-scope variable (a memo, cache, singleton, module-scope `let`) or writes state outside the module (`window`, `globalThis`, storage, IndexedDB, `process.env`, files), and add an O(1) `beforeEach` reset. Between files that import the module, detection is `1 - 0.5^n` per ordered pair, so ten runs reach 99.9%. `related` never runs a file that does not import it, so for state outside the module the cleanup in the test itself is the guard: restore what you wrote in `afterEach`.

```bash
LOGS="$(git rev-parse --show-toplevel)/.logs"; mkdir -p "$LOGS"
# Path relative to apps/myk9show. `related` also exits non-zero when no test
# imports the module: a gap to fix, not a pass.
cd "$(git rev-parse --show-toplevel)/apps/myk9show" && { FAILED=0; for i in $(seq 10); do pnpm vitest related src/<module>.ts --run --sequence.shuffle > "$LOGS/shuffle-related-$i.log" 2>&1 || { FAILED=$i; break; }; done; echo "FAILED_RUN=$FAILED"; }
```

#### Failure handling (both passes)

If tests fail:

1. Read the failure output carefully
2. Fix the root cause (not just symptoms)
3. Re-run the failing tests
4. Maximum 5 fix iterations — stop and report if still failing

### Step 2: Review Changes

```bash
git status
git diff --stat
git diff
git log -3 --oneline
```

- Review staged and unstaged changes
- Identify what changed and why

### Step 3: Stage Changes

```bash
git add <specific-files>
```

- Stage files relevant to the current work
- Do NOT stage `.env`, credentials, or secrets — warn if detected
- Prefer specific files over `git add .` — in a shared checkout a blind `git add -A` sweeps another agent's WIP

### Step 4: Commit

Draft a conventional commit message:

- Prefix: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`
- Scope: affected area (e.g., `entries`, `scoring`, `ui`)
- Summary: concise, present tense, under 70 chars
- Body: bullet points explaining WHY, not what
- Trailer: the `Co-Authored-By` line the instruction file (`CLAUDE.md` / `AGENTS.md`) prescribes for your harness

```bash
git commit -m "$(cat <<'EOF'
type(scope): summary

- Why this change matters
- Impact on users/developers

Co-Authored-By: <harness trailer from the instruction file>
EOF
)"
```

### Step 5: Push

Push after committing. A push to a feature branch needs no confirmation; a push to `main`, or any `--force`, is a shared-system mutation that does (Auto Mode rules in the instruction file).

```bash
git push
```

If upstream not set:

```bash
git push -u origin HEAD
```

### Step 5b: Migration Deploy Check

After pushing, check if this commit touched a migration file. If so, remind the user to deploy to Supabase — `git push` does NOT deploy DB migrations, and `supabase db push` must not run from an unmerged branch.

```bash
if git diff HEAD~1 --name-only | grep -q '^supabase/migrations/'; then
  echo "⚠️  Migration changed — after merge, push it with the db-push skill (Step 2; owner approval before --yes)"
fi
```

### Step 6: Confirm

```bash
git log --oneline -1
git status
```

Report the commit hash and confirm push succeeded.

## Rules

- NEVER skip validation, but choose the risk-appropriate level above
- NEVER commit if checks fail — fix first
- Maximum 5 fix iterations per check (typecheck, lint, tests) — if still failing, stop and report
- Push after committing; confirm only for `main` or `--force`
- Use HEREDOC for commit messages
- Include the harness `Co-Authored-By` trailer for AI-assisted commits
- Do NOT create new test files during a commit — only run existing ones
- Do NOT merge from this skill — hand off to `/ship-pr`

## Lessons

Traps that belong to this work, moved from `CLAUDE.md` § LESSONS (MYK9-1790). Each points at its incident in `docs/lessons/README.md`; `lessonGuards.test.ts` checks every anchor here has a `**Guard:**` line.

- **A timeout-class flake needs shuffle order AND a slow environment**: replay with `taskpolicy -b pnpm vitest run <file> --coverage --sequence.shuffle`, and keep the `beforeEach` reset O(1) in the leaked state's size (`store.clear()`, not per-row deletes). (docs/lessons/README.md#timeout-class-flake)
- **A stale package `dist` gives a false `tsc` failure and a false vitest pass at once**, and `pnpm exec vitest` skips the `qa:dist-fresh` check that the app's `pnpm test` runs first. (docs/lessons/README.md#stale-package-dist)
- **A test that greps source text proves someone typed the thing, not that it does anything**, so it certifies a no-op as a fix. Assert rendered geometry or behavior, and when a fix's premise is "library X defaults to Y", read the installed package first. (docs/lessons/README.md#source-text-tests)
- **A vitest `Test timed out in Nms` names the `it()`, not what was running when the clock expired.** Instrument phases with `performance.now()` before concluding anything; `userEvent.type` into a controlled input bound to a persisted zustand store costs ~512ms/char under coverage, so type the fewest characters the assertion needs. (docs/lessons/README.md#vitest-timeout-names-it)
- **A field plumbed through the data layer can be dropped at the last hop** by a hand-picked `.map(…)` projection, and a unit test on the pure function cannot see it. When a fix adds a field to a prop, check every projection over that prop, and pin it with a test that renders the component on the real prop shape. (docs/lessons/README.md#last-hop-drop)
- **A comment naming the thing satisfies any grep-based test or guard.** Assert behavior (extract and run the shell/function against a stub); when a guard must know "does anything invoke X", prefer a declared list that fails loud on omission over a scan that guesses. (docs/lessons/README.md#comment-satisfies-grep)
- **A mutation test you don't confirm actually mutated is a green light you trust too much** — as is a guard test whose setup never reaches the condition. Match headings exactly, never `index()`; print WHERE the change landed; break the implementation and watch THAT test go red. (docs/lessons/README.md#mutation-actually-mutated)
- **When a suite has never run, every red is a claim about the harness first**, and a green in it may be a test that cannot fail. Read the failure artifact before theorising, audit every stale locator in one pass rather than one CI round trip each, and give any absence-assertion a positive control on the same page and collector. (docs/lessons/README.md#dead-suite-reds)
