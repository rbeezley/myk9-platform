## Context

Checked 2026-12-26:

- One Vercel project, `myk9-platform-myk9show`, on a **Hobby** team. Git deploys are off; `deploy-myk9show.yml` builds in Actions and uploads with `--prebuilt`.
- One Supabase project, `sojmvhhwsjxmfistvzbe`, on a Pro org. Physical backups on. An encrypted export to R2 runs daily (hourly on show weekends); `docs/operations/independent-database-restore.md` restores it into an existing project (25m12s on 2026-09-08). It does not restore `cron.job`, `vault.secrets` or uploaded files.
- myK9Q does the same job with a `develop` branch on a second domain and one shared database.

## Decisions

### Owner (MYK9-44 comments, 2026-12-26)

1. Two databases. Today's project stays production. The development site never points at it.
2. The recovery-drill project is kept as development (about $10 a month).
3. Refresh is one way and scrubbed before use. Stripe test keys; no real email or texts (narrowed by 8 below: email to approved testers).
4. No production deploys Friday evening to Monday morning unless the owner types an approval. Emergency: lost data, payments or scoring.

5. Plan approved, with the weekend rule starting 2027-01-22 (decision card, 2026-12-26).
6. 2026-12-28: build now rather than after the Stripe cutover. The database still comes from the 2027-01-02 drill, and drill 3 must pass before it is relied on.
7. 2026-12-28: outside testers use the development site. It starts with made-up shows, not a copy of production.
8. 2026-12-28 (decision card): testers get in with invite-only sign-in, not Vercel's login, a private link or a shared password.

### Technical

- **Release a tested commit, not a `develop` branch.** The existing workflow already deploys a pinned `main` SHA and refuses rollbacks. A second long-lived branch would drift and need its own merges. Consequence: a release carries every commit up to the tested one. The show freezes already hold non-fix merges when that matters.
- **Preview environment, not a Vercel custom environment.** A custom environment needs Pro. The development values live in a GitHub `development` environment and the workflow passes them to the build, so nothing is scoped to a Git branch and ordinary previews never get them. The workflow fails unless the settings and the built files point at the development project and carry no production, service or live Stripe key.
- **Its own workflow (changed 2026-12-28, was a `target` input).** `deploy-practice-site.yml` builds as Preview, deploys prebuilt and aliases `dev.myk9show.com`, so the production workflow is untouched. On demand, not per merge (100 deployments a day, shared). Each build stamps `build-sha.txt` as production does.
- **Tested-commit gate, all three paths.** Production front end, `db push` and `functions deploy` each run from a clean checkout of one SHA, and refuse it unless it has a successful development record and the operator's `tested` confirmation. The record lists the SHA, the migrations applied and the functions deployed. Newer `main` commits never ride along.
- **Weekend gate.** One script computes the window in `America/Chicago`. The workflow, and the `db push` and `functions deploy` paths, call it. Outside the window it passes; inside it requires the owner's approval text and records it. It cannot prove who typed it: agents may pass only words the owner typed. The show freezes (MYK9-3239) still apply on top and are not changed.
- **Weekend window: Friday 18:00 to Monday 06:00.** Our reading of "evening" and "morning". Owner may change it.
- **Invite-only, no wall in front.** `dev.myk9show.com` gets a Vercel Deployment Protection Exception; other preview URLs stay protected. Sign-up is closed in the development project's Auth settings, so only accounts we create can sign in. Signed-out visitors can read the public pages, which hold made-up shows only. `noindex` is sent. This holds only while the data is made up: a plan to load production data must close the site first.
- **Email allowlist in the shared sender.** On any hosted project other than production, `resendEmail.ts` sends only to addresses in the `EMAIL_ALLOWLIST` secret; with none, nothing is sent. Both copies of the sender stay identical.
- **One way in for production data.** Production data exists in the development project only as the output of the refresh command. The 2027-01-02 drill empties the kept project the same day. It is then loaded with made-up shows (`supabase/seed-demo.sql`) and tester accounts, never a copy of production.
- **Refresh by export restore, not dashboard clone.** The clone copies scheduled jobs and one ran on 2026-09-07. The export path leaves jobs and secrets behind and keeps the project's URL and keys.
- **Scrub runs inside the restore transaction**, before `COMMIT`, so an unscrubbed copy is never readable. It rewrites Auth, identity and contact emails and phones; deletes sessions, refresh tokens, one-time and recovery tokens, MFA factors, flow state and the Auth audit log; clears password hashes; and clears queued email/SMS and push subscriptions. Allowlisted testers keep their accounts and get a development-only password. It fails, rolling the restore back, if a column that looks like a contact or credential field is not classified. Names and addresses remain, as the owner was told.
- **The refresh applies no migrations.** It restores, scrubs and verifies with jobs unscheduled, then recreates the development jobs. Unreleased migrations go back on afterwards through the normal development release, which only ever sees a scrubbed copy. A failed refresh leaves jobs off.
- **Separate commands, explicit refs.** Development database and function commands name the development ref every time and never relink the Mac's production link. The refresh refuses the production ref.

### Order for a fix that touches the database

Merge, apply the migration to development, deploy its functions there, deploy the development site, test. Then on a weekday, from that same SHA: production `db push` and `functions deploy` (owner's typed words, as today), then the front end.

## Risks

- **Schema drift** between projects: a refresh restores production's schema, which undoes unreleased development migrations. Run a development release after a refresh.
- **Development reads production Storage URLs** in restored rows. It cannot write there with development keys.
- **Live Stripe IDs** in copied rows do not resolve in test mode; replaying a payment bug needs a new test payment.
- **Restore gaps:** publication membership and Auth sign-in after restore are unproven until drill 3 (2027-01-02). If drill 3 fails, fix that before building on the project.
- **Hobby terms** limit use to personal or non-commercial (`vercel.com/legal/terms`). The owner chose to move to Pro before 2027-01-22 (task 0.4).

## Rollback

The development pieces can be removed without touching production. Production keeps its current workflow; the two new gates are removed by reverting one commit.
