## Why

After launch, a fix pushed to `myk9show.com` reaches real exhibitors at once, and there is nowhere to try it first against realistic data. The owner asked (2026-12-26):

> "After the launch I want to push any fixes to a development site first and when it passes testing push it to production. We shouldn't push to production on weekends, so this development site allows us to make fixes and test them on the weekend."

This replaces the 2026-07 version of this change, which made today's Supabase project "staging" and created a new production project. The owner reversed that on 2026-12-26: today's project stays production, so real entries never have to move.

## What Changes

- A development site at `dev.myk9show.com`: Vercel Preview builds of a tested `main` commit, not indexed, with a "Practice site" banner. Accounts are by invitation; sign-up is closed.
- Outside testers (club secretaries) practise there with made-up shows, and get its email only if their address is on the approved list (owner, 2026-12-28).
- A development Supabase project: the one created by the 2027-01-02 recovery drill, kept (MYK9-3641).
- Later, under its own plan: a one-way refresh of that project from the encrypted production export, with emails and phone numbers rewritten and production sign-in material removed. It is not part of the first build, because it would wipe testers' shows.
- Stripe test mode, no texts, and email to approved testers only.
- Production releases only a commit that was deployed to the development site.
- No production releases (front end, migrations, Edge Functions) from Friday 6 PM to Monday 6 AM America/Chicago without the owner's typed approval.

Non-goals: no new app page or UI; no second production project; no continuous sync or replica; no copy of uploaded Storage files; no automatic promotion.

## Capabilities

### New Capabilities

- `staging-production-release-promotion`: isolated development and production environments, tested-commit release, the weekend window.

### Modified Capabilities

None. The Phase 1 deploy verifier requirements change only if the build finds they contradict this; that is task 4.4.

## Impact

Tracking: [MYK9-44](https://linear.app/myk9-platform/issue/MYK9-44). Related: MYK9-3641 (drill keeps the project), MYK9-110 (exports and drills), MYK9-3239 (show freezes). MYK9-11 (Stripe cutover) no longer blocks the build (owner, 2026-12-28) but has priority if the two compete.

Touches `deploy-myk9show.yml`, deploy scripts, Vercel Preview variables and a domain, one Supabase project's configuration, and the shared agent rules.
