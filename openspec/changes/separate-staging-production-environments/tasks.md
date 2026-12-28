## 0. Before the build

- [ ] 0.1 MYK9-3641: the drill runbook keeps the project and, once its checks are recorded, deletes all restored data the same day.
- [ ] 0.2 Run the 2027-01-02 drill; drill 3 passes (owner, Mac).
- 0.3 Dropped 2026-12-28: the build no longer waits for the Stripe cutover (MYK9-11).
- [ ] 0.4 Owner upgrades the Vercel team to Pro before 2027-01-22.

## 1. Development database

- [ ] 1.1 Edge Functions deployed to the development ref with `--no-verify-jwt`; secrets are test or sandbox values only, with no Twilio secrets.
- [ ] 1.2 Vault values and scheduled jobs created pointing at development; none references the production ref. One script unschedules and recreates them for the refresh.
- [ ] 1.3 Auth site URL and redirects, Turnstile and Stripe test webhook for the development domain.
- [ ] 1.4 Publications match production; record any difference.
- [ ] 1.5 Made-up shows loaded, sign-up closed, a login per tester, `EMAIL_ALLOWLIST` set (MYK9-3711).
- [ ] 1.6 The shared sender enforces the allowlist off production, with tests (MYK9-3708).

## 2. Development site and releases

- [ ] 2.1 Failing tests first for the deploy scripts: target selection, wrong Supabase ref or live Stripe key refused, tested-commit refusal on all three paths, window refusal and approval.
- [ ] 2.2 `target` input on `deploy-myk9show.yml`; development values in a GitHub `development` environment.
- [ ] 2.3 `dev.myk9show.com` alias and its Deployment Protection Exception (owner confirms the Vercel setting and DNS changes).
- [ ] 2.5 "Practice site" banner and `noindex` on development builds only (MYK9-3709).
- [ ] 2.4 Release-gate script (tested SHA and weekend window), called by the workflow and by the database and function deploy paths.

## 3. Refresh (later, under its own plan; not part of the first build)

- [ ] 3.0 Plan approved by the owner, including how the site is closed to strangers and what happens to testers' shows.
- [ ] 3.1 Scrub with tests on synthetic rows, including sessions, tokens, password hashes and an unclassified contact column.
- [ ] 3.2 One command: suspend jobs, download, decrypt, restore and scrub in one transaction, verify, recreate jobs. Applies no migrations. Refuses the production ref.

## 4. Proof and rules

- [ ] 4.1 Rehearse one fix with a migration end to end; production rows, schema and deployment unchanged until release.
- [ ] 4.2 A weekend-dated production release is refused without approval.
- [ ] 4.3 Shared agent rules, deploy and db-push skills state the development-first order and the weekend rule, with its start date.
- [ ] 4.4 Retire the dormant `deploy-staging.yml` and `deploy-production.yml`, and update the Phase 1 verifier and its spec to match.

## Validation Profile

- Risk: high
- Validation: full
- Rationale: release authorization, a second database holding copied personal data, and offline clients bound to an environment.
