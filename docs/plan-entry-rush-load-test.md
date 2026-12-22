# Entry-opening rush load test

> **Status:** Active

Linear: MYK9-3024. Reuses the G9 harness (`apps/myk9show/src/test/load`, `.github/workflows/load-rehearsal.yml`) and its platform sampler. Stripe **test mode only**. Building only; running against production needs the owner's typed go and the owner resizing the database.

## Scenario (from the issue)

N exhibitor sessions (steps 50, 100, 200, 300, 400) arrive over a 2 to 3 minute ramp. Each signs in, opens the show page and entry form, picks 1 to 3 dogs and a few classes, reviews fees and pays with Stripe test mode. About 70% enter one or two dogs, 30% larger multi-dog entries, about 10% go back or retry. A few classes have limited slots so the full-class and waitlist paths run.

Variant (MYK9-3203): `arrival: together` has 50 signed-in exhibitors waiting on the show page who all open the entry form at the same second. Same fixture, driver, teardown and targets; see the load README.

## Does this duplicate an existing surface?

No new app surface. It adds a second scenario to the existing load harness (same run label, sampler, evidence and cleanup gates). It does not build a request-level generator: the README forbids that, and entry plus checkout are writers, which stay on real browsers.

## Split into PRs (PR 3 became 3a, 3b and 3c)

1. **Fixture and cleanup.** A dedicated, clearly named rush club and show with entries open and four classes, two of them limited to 40 entries (a trial rejects a repeated class, so one class per element). A script that creates up to 400 test exhibitor accounts with one dog each (auth admin API, service role, test passwords from env, deterministic emails and id ranges). A cleanup script that removes the show's entries, orders, payment rows, waitlist rows and the test accounts, then verifies with count queries. Unit tests for the plan and cleanup SQL. Needs migration review only if a table is added (none expected).
2. **Exhibitor driver and scenario.** An `entry-rush` scenario (steps, ramp, mix of entry sizes, retry share), a Playwright exhibitor session that enters and pays through Stripe test checkout (reusing `payOnStripeCheckout`), targets from the issue, and reconciliation: no duplicate or lost entries, no charge without an entry or entry without a matching charge, no class over capacity, waitlist order. Money review: Opus thread, Codex review.
3. **Workflow and evidence** (3a hosted guard and Stripe-managed webhooks, merged as 5250; 3b step aggregation and evidence; 3c the GitHub workflow, `entry-rush-rehearsal.yml`). A dispatch input or separate workflow selecting the entry-rush scenario per compute size and step, evidence rendering (per-size highest passing step, CPU, connections, slow queries), cleanup job with count verification, and a README section.

## Open questions for the owner

- Targets in the issue are marked "to confirm with Richard".
- Whether the rush uses the existing sandbox Stripe account on a load club or a separate test club (default: separate rush club, same sandbox account).
- Runner budget: 400 browsers that each load Stripe checkout exceed the 16-runner layout; decide between fewer browsers per runner with longer ramps or a hybrid where reads are virtual and only submit and pay are browsers.

## Testing phase

Unit tests for each pure piece in every PR. Fixture and cleanup are proven on an isolated stack before any hosted run. No hosted run without the owner.
