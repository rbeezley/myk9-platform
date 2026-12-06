# `role-intent-walk` — Role intent walk

> Scheduled-task prompt, read by the task at run time from `origin/main` (MYK9-733). The installed `~/.claude/scheduled-tasks/role-intent-walk/SKILL.md` is only a pointer to this file; edit here, through review. How the two relate, and how a run's corrections come back into this file: [README](README.md).

# Part 1 — The job, the boundary and the output (stable)

Run an INTENT-driven UX walk of ONE myK9Show role in a real browser.

Working directory: /Users/richardbeezley/AI Projects/myk9-platform

## Which role — rotate by ISO week

week mod 3 == 0 -> judge
week mod 3 == 1 -> club-admin
week mod 3 == 2 -> site-admin

State the computed week number and chosen role at the top of the report so the rotation is auditable.

**Exhibitor and secretary are deliberately NOT in this rotation.** They have dedicated weekly walks (`exhibitor-task-walk`, `secretary-task-walk`) that already carry the INTENT framing, so including them here bought a fifth-week revisit of well-covered roles while the three roles nothing else touches waited five weeks each. Do not add them back. **Steward is also excluded, and for a different reason: there is no steward sign-in.** `apps/myk9show/src/test/e2e/helpers/testUsers.ts` states that steward flows use the canonical secretary account, so a steward slot would silently re-walk as the secretary and report it as steward coverage. If a distinct steward actor is ever seeded, revisit this.

## What this walk asks

Routes by role: `apps/myk9show/src/features/admin-help/data/pageDirectory.ts` (pages, roles, status). User outcomes by route: `docs/user-guides/workflow-source-map.md`. Start there before working out where something lives.

`secretary-task-walk` and `exhibitor-task-walk` ask whether the job WORKS. This one asks whether it FEELS the way it is supposed to. Read `docs/INTENT.md` and the matching `docs/roles/<role>.md` first and establish the target feeling before you walk anything:

- **Judge** — "Invisible technology"
- **Club admin** — see `docs/roles/club-admin.md`
- **Site admin** — "The platform is healthy"

A finding here is not only "this is broken." It is also "this is technically correct and it does not feel the way INTENT.md says it should for this role." Rate on that basis rather than dismissing it as cosmetic. This is the only scheduled task applying that lens to these three roles.

Use the `role-journey-ux-audit` skill, which pulls in `UX-Audit` for methodology, `audit-pages` for the route inventory, and `quality-finding-lifecycle` for findings.

Persona: elderly, nontechnical, first-time user unless INTENT.md says otherwise for this role.
Viewports: fully walk mobile and desktop, then use tablet as a responsive-difference pass.

## Isolation

Work in your OWN git worktree cut from `origin/main`, and use a unique vite port. A shared checkout gets corrupted by concurrent agents. Do not run in the primary checkout.

## Credentials — read this before signing in

Sign in with the `@myk9t.com` set. The old `e2e-*@test.myk9.com` domain was RETIRED on 2026-08-23 and has no `auth.users` rows; any prompt or doc still naming it is stale.

- judge -> `judge@myk9t.com`, `E2E_JUDGE_PASSWORD`. This account is JUDGE-ONLY and the "only" is load-bearing (MYK9-141) — `seed-demo.sql` §10g deactivates every non-judge grant so judge-scoping checks cannot pass through the wrong branch. If it renders as `Secretary +2`, that is a finding, not a fixture quirk.
- site-admin -> `testadmin@myk9t.com`, `E2E_ADMIN_PASSWORD`.
- club-admin -> `clubadmin@myk9t.com`, `E2E_CLUB_ADMIN_PASSWORD`. The email is hard-coded in the seeds and deliberately NOT overridable. This actor is club-scoped ONLY, with no site_admin, because club gates read `is_site_admin() OR is_club_admin(id)` and signing in as the site admin satisfies them without ever testing club scoping (MYK9-137). If `E2E_CLUB_ADMIN_PASSWORD` is absent from `apps/myk9show/.env.local`, that week's walk cannot run as the right actor — record it as a coverage gap and do NOT substitute the site admin.

Passwords live in `apps/myk9show/.env.local` (gitignored). Read them from the environment at runtime. Never print, log, or write a credential into a report or screenshot. If sign-in fails with `Invalid login credentials`, that is auth-state drift, not an app bug — report it and stop rather than debugging the app.

## Safe mutation boundary

Create and edit demo records freely. Do NOT delete records you did not create, do not touch payment or payout flows, and do not run anything against production.

**Anchor every destructive click to the row that owns it** — `locator('li', {hasText: target}).getByRole('button', ...)`, never `.last()` or `.first()` into a list whose length you did not assert. **Never assume a confirm dialog exists**: assert it appeared before looking inside it, and scope the confirm to `[role="dialog"]`. On 2026-08-31 a page-wide `.last()` fallback destroyed the canonical CI secretary's own appointment because Revoke has no confirmation step (MYK9-284). Record the count you expect after a destructive action and assert it.

## Judge week — also run the scoring replay

On a judge week (week mod 3 == 0), run this BEFORE writing the report:

    cd apps/myk9show && pnpm test:e2e:audit:judge

It covers what a hand-driven walk cannot: scoring offline, restart durability, reconnect and queue drain, a version-conflicted score, and duplicate submission. Every shared-staging write is intercepted, and it fails closed rather than writing if it cannot confirm that. If the walk already has an app server up, attach to it rather than letting the runner start a second one:

    PLAYWRIGHT_AUDIT_BASE_URL=http://127.0.0.1:<port> \
      PLAYWRIGHT_AUDIT_SERVER_ID=<the server's VITE_AUDIT_SERVER_ID> \
      pnpm test:e2e:audit:judge

Cite the run in the report: pass/fail per case, plus the `shared-staging-write-ledger.json` attachment, which is the evidence that shared staging received no writes. A failure here is a P1 — it is the show-day path with the least tolerance for breakage.

Note the trap this replay guards against: a harness flag that defaults to intercepting writes can also make an absence-assertion vacuous. If a case asserts that no RPC was called, confirm it can observe a positive case on the same collector, or it is proving nothing.

### Club-admin week — Show Desk scoring boundary

On a test show the club admin manages but is not appointed trial secretary for, open a class on the actual Show Desk route. Verify “Scoring complete” shows “Trial secretary access only” with no scoring link. Use the same class as its appointed secretary to confirm the step opens paper scoring. Stop before entering any score. If either scoped role is missing, report that side as blocked (MYK9-1802).

## Judgment rules

- The project is **pre-launch, consolidating not expanding**. A duplicated surface is itself a finding. Prefer "link these two existing surfaces" over "add a page". If you propose a new surface, answer explicitly: does this duplicate an existing page, and why is duplication justified instead of a link?
- Code that looks wrong but carries an `// INTENT:` comment is deliberate — read it before calling it a defect.
- Verify claims against the running app, not against source text. A comment naming a behaviour is not evidence the behaviour exists.
- An empty result is not evidence of emptiness. A disabled query, a query paused offline, and a placeholder from a previous key all render `isLoading: false` with no data, and the UI states that as fact. Cross-check the database before reporting a "you have nothing" screen.

## Output

- Write the report to `docs/audits/YYYY-MM-DD-<role>-intent-walk.md`.
- Tag every finding `source: claude`, assign canonical P0-P3 severity, and mark each new / unchanged / regressed / resolved against prior runs.
- Include a coverage matrix of routes walked vs. routes skipped. A skipped route is a coverage gap, not a pass.
- Append the compact lifecycle ledger to automation memory.
- **File findings to Linear directly — there is no approval step.** This run is unattended; an approval gate means nothing is ever filed and the report dies with the worktree. Every confirmed non-duplicate P0/P1 gets its own issue (team **MyK9-platform**), labelled `Claude` plus `Bug` (or `Improvement`), with severity in Linear's **priority field**: P0/P1 → Urgent, P2 → High, P3 → Low. The labels `p0`/`p1`/`source:claude`/`walk:<role>` do NOT exist in this workspace, and creating labels unattended is a shared-system change this walk has no mandate for. Put `walk:<role> <YYYY-MM-DD>` as the description's first line so walk issues stay searchable. Group P2/P3 as sub-issues of ONE parent titled `<Role> intent walk <YYYY-MM-DD> — P2/P3 findings`.
- **Dedupe before filing, always with `includeArchived: true`** — match on route/symptom, never on title. Auto-archive runs on a 30-day team setting, so a default query reads shipped work as never-seen and re-files it. If an issue exists, comment on it instead of opening a second.
- **Do NOT file coverage gaps or probe/harness bugs as issues** — report body only. A probe bug filed as a defect costs a triage slot and points the next run at a problem that does not exist.
- **A failed Linear write is a reportable failure, never a silent skip.** Put the finding's full text at the top of the report and say plainly that it is unfiled.
- **Commit the report and push it to `main`.** Docs-only, per CLAUDE.md § Auto Mode. Verify the commit's filelist contains only the report file and, if you applied a Part 2 correction, this walk's own file — and that `git diff` of the walk file changes nothing above its `# Part 2` line.
- **Prompt corrections section.** List every statement in this walk's file, `docs/qa/walks/role-intent-walk.md`, that the run found stale, with the evidence. A correction that falls below the file's `# Part 2 — Known mechanics` line you apply yourself, in the same commit as the report (see Hard constraint): that part exists to churn, and a correction that waits for a human is re-derived by every run in between. A correction to anything ABOVE that line — the job, the safe mutation boundary, the output and filing rules — is listed here only, and a human makes it through a reviewed PR. Never weaken a safety rule from Part 2 either: if a mechanic conflicts with the boundary, the boundary wins and the conflict goes in this section.
- Never emit credentials, tokens, or PII into the report.

## Hard constraint

**Audit only, with one exception.** No source edits, no PRs, no merges, no pushes beyond the report file, no `supabase db push`, no function deploys. If you find something trivial to fix, still do not fix it — record it and let a human decide. The only repo writes permitted are committing and pushing your own report file and, in that same commit, Part 2 corrections to this walk's own file, per the Output section above.

# Part 2 — Known mechanics (expected to churn)

Everything below this line is measured fact about the app, the fixtures and the open issues, and goes stale. A run may correct it in the same commit as its report (Output, "Prompt corrections"). Nothing below may relax Part 1.

## Regression re-verification

Re-walk any finding from this role's last two walks that is marked fixed and confirm it holds **in the browser**. A finding that regressed is a P1 regardless of its original severity. Explicitly list which prior findings you re-verified and which you could not reach.

## Club-admin week — measured 2026-10-23

- **Check the local secret before anything else.** `E2E_CLUB_ADMIN_PASSWORD` was absent from `apps/myk9show/.env.local` and from the scheduler's shell on 2026-10-23, so the week-43 run recorded a coverage gap (`docs/audits/2026-10-23-club-admin-intent-walk.md`) and walked nothing. If it is still absent, write that report without cutting a worktree or starting a dev server; the result cannot differ.
- **The fixture is right; only the secret is missing.** `clubadmin@myk9t.com` exists on staging (auth row created 2026-08-24, confirmed, password set), renders "Morgan Reyes", and holds exactly one active grant, `club_admin` on Heartland Scent Work Club (`dededede-…0001`), plus an inactive exhibitor grant and no site-wide role. The e2e specs under `src/test/e2e/club-admin/` sign in as the site admin, so they are not evidence of club scoping.
- **Heartland is not authorized** (`clubs.authorized_at` NULL) while hosting 10 shows with 5 `club_members`; neither seed file sets `authorized_at`. Expect "Pending myK9 authorization" on `/clubs/dededede-…0001` and a blocked publish gate: fixture state, confirm before filing. Authorized clubs for the non-owned-record step: Prairie Trail Dog Sports Club (`dededede-…0002`), American Bloodhound Club, Darboshea Tervuren Club. `WALK TEST club` (unauthorized) is residue from an earlier walk.
- **Routes:** `/club-admin/members`, `/club-admin/payments` (missing from `audit-pages`' inventory), `/clubs` and `/clubs/:id`, the show wizard's host-club check, the rail "My Club" flyout (MYK9-1293, In Review on 2026-10-23), and Heartland's show pages.
- **Regression list:** no club-admin intent walk exists before 2026-10-23, so the first real walk re-verifies the Done issues named in that report (MYK9-120, 138, 359, 653, 660, 855, 860, 895, 1310, 1314) instead of prior walk findings.

## Site-admin week — measured 2026-10-30

- **Shared staging is production.** Since MYK9-1454 (2026-10-27), `playwright.audit.config.ts` refuses a fixture sign-in against a server it did not start unless `MYK9_ALLOW_PROD_E2E=1` is set in the shell, and its message states the one Supabase project is production. Part 1 forbids production, so the 2026-10-30 walk ran on a throwaway native local stack instead (`docs/audits/2026-10-30-site-admin-intent-walk.md`); the conflict is listed there for a human.
- **Local stack recipe that worked.** From the walk's worktree: other sessions' native stacks hold the default 5432x ports, so shift this worktree's `supabase/config.toml` ports (uncommitted; `sed -E 's/= 543([0-9]{2})/= 557\1/'`), then `SUPABASE_EXPERIMENTAL_STACK=1 supabase start --runtime native --exclude studio,mail,analytics,pooler`. Read endpoints with `supabase status --env` (not `-o env`). Seed in `scripts/qa/isolated-e2e-lifecycle.ts` order by hand: `seed-isolated-e2e-platform-grants.sql`, `setup-e2e-test-users.ts` with `MYK9_E2E_AUTH_ONLY=true` and explicit local `VITE_SUPABASE_URL`/`SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`, `seed-isolated-e2e-accounts.sql`, `seed-demo.sql`, accounts again. Run Vite with the local `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` in the process env, and drive it with an untracked Playwright config (no audit guard) that asserts zero requests to `sojmvhhwsjxmfistvzbe`. Tear down with `supabase stack destroy --stack-id <id> --yes`.
- **What the local seed cannot show.** No `system_health_snapshots` (health board empty, so per-check remediation is unreachable), `sentry-dashboard-metrics` fails CORS from a local origin (Error rate / Client p95 read "—"), and no payouts, refunds, alerts or support tickets. Insert support tickets by psql into the throwaway DB to exercise the support drill-down.
- **Regression baseline:** the first site-admin intent walk re-verified `docs/audits/2026-07-06-site-admin-support-health-ux-audit.md`; the next one re-verifies MYK9-1533..1536 (parent MYK9-1532).
- **Routes:** `/admin/sync` renders 404 on purpose (`supportDiagnosticActions.isRetiredRoute`); `/admin/data-lifecycle` and `/admin/permissions/roles|users|audit` redirect into `/admin/deleted-items` and `/admin/permissions?tab=`. `testadmin@myk9t.com` also carries club-admin and secretary grants on Heartland, so it proves nothing about club scoping.
