# Premium is free for everyone at launch: one switch, subscription code kept (MYK9-2598)

> **Status:** Active

Linear: MYK9-2598. Owner decisions on 2026-11-29 and 2026-12-01 (shape A). No code has been written.

## Why

The exhibitor Premium tier ($4.99 a month or $49 a year) locks title tracking, historical result entry, health records, the training journal, pedigree and statistics. Those are data-entry features. They keep an exhibitor using the app between shows, and the money is in entry fees, not subscriptions.

The owner decided to give these features to every account at launch, and to keep the subscription code switched off in case a paid tier returns.

## Owner decisions (2026-11-29)

- **Premium is free for everyone at launch, as a switch.** The subscription code stays in the repo and stays tested.
- **Rejected: delete the subscription code now.** Hard to undo, and a later paid tier would have to be rebuilt.
- **Rejected: keep Premium paid.** It puts a paywall on data entry and needs four open subscription issues finished before launch.
- **Rejected: a separate app for pet owners.** A pet-owner landing page into the same app can test that idea after launch.
- **AskQ: 10 questions a day for every account**, today's standard limit.
- **Founding members get nothing instead.** No founding grant is active.
- **Terms of service: update them.** Section 4.3 and the refund line in section 4 no longer describe Premium as a paid subscription while the switch is on. The user guides in `apps/docs` do not mention Premium pricing.

## Owner decision (2026-12-01): shape A

The plan review stopped at round 2 under the convergence rule: every round-2 finding was about the cutover ceremony that round 1 had added. The owner chose to cut that ceremony down to its real risk.

- **One operator check at the switch.** Right before the switch migration is pushed, the operator lists Stripe subscriptions in any status that can still charge (`active`, `past_due`, `trialing`) and confirms there are none. Open subscription Checkout Sessions are expired in the same sitting: once straight after the push, and again after a short wait for requests already in flight (see Cutover).
- **The switch and the checkout refusal are the same event.** The refusal reads the switch, so the moment the switch is on, no new subscription session can open. There is no window between them.
- **No paid-mode browser walk.** Paid mode keeps its unit and SQL tests. Turning Premium back on later gets its own plan, with its own browser walk, written when that day comes.

Rejected: B, the full four-step cutover with a nightly paid-mode walk (a new isolated CI job, a sandbox Stripe price and switch isolation, all to protect a state with no users). C, deferring the change until after the December mock show.

## What the data says

Read from the linked database on 2026-11-29:

| Fact                                                           | Count |
| -------------------------------------------------------------- | ----- |
| Exhibitor profiles                                             | 34    |
| Paid subscriptions, active or lapsed                           | 0     |
| Entitlement grants, all time (founding and complimentary)      | 1     |
| Entitlement grants active today                                | 0     |
| Row-level policies that check Premium, on the applied database | 20    |
| Tables those policies protect                                  | 10    |
| Other database functions that check Premium                    | 1     |

Re-read on production on 2026-12-01: all 34 `exhibitor_profiles` rows have `subscription_tier = 'free'`. Six carry a Stripe customer id, left by test checkouts. Nobody pays.

Three things follow.

1. **Nobody is paying and nobody holds an active grant.** The switch changes no existing account's billing.
2. **Every Premium check goes through one function**, `public.has_effective_premium_access` (`supabase/migrations/20260724120000_subscription_entitlement_grants.sql`). The 20 policies guard inserts and updates on `vaccinations`, `medications`, `allergies`, `vet_visits`, `ofa_screenings`, `genetic_screenings`, `training_journal_entries`, `training_milestones`, `pedigree_ancestors` and `manual_results`. Changing that one function changes all of them. No policy is rewritten.
3. **The one other caller is AskQ.** `reserve_askq_query` gives 50 questions a day to Premium accounts and 10 to everyone else.

## Design

### The switch

One true-or-false setting on the existing site settings row: `platform_settings.premium_included`. That row already holds operator switches (`payouts_require_approval`, `stripe_livemode`).

- **On:** every signed-in account has Premium. Nothing can be bought.
- **Off:** today's behaviour, unchanged.

The setting is the only switch. The server reads it to allow writes. The app reads it to decide what to show. There is no second flag in the app's build.

**[EXPANDED]** While the app is online it re-reads the switch at least every five minutes, so the two agree within that time. Offline, the app shows the last value it saw (see App, item 4). The server is always the authority: whatever the app shows, a write the server does not allow is refused.

**[ADDED] Who can change it.** There is no screen for it. The only writers are a migration and a site admin's direct update, which the existing update policy and write guard on `platform_settings` already limit to site admins. Each change sets the row's `updated_at` and `updated_by`. Every change to production needs the owner's go-ahead.

### Server (one migration, then a one-row migration)

1. Add `premium_included boolean not null default false` to `platform_settings`. Grant `anon` read on that one column, the same way the fee columns are granted (`20260823160000_platform_settings_anon_fee_read.sql`), because the public pricing address needs it. **[REVIEW]** The runtime anon-grant monitor allows exactly the three fee columns today, so the same PR adds `premium_included` to the allowlist in `anonGrantChecks.ts`, with its fixtures and tests, and updates `platformSettingsAnonFeeReadContract.test.ts`, which pins both the anon-readable columns and the table's shape. Without this, every health run after Phase 1 reports the intended grant as unexpected and CI goes red.
2. Move today's body of `has_effective_premium_access` (paid subscription or active grant) into a new function, `has_paid_or_granted_premium`. No client role may execute it.
3. `has_effective_premium_access` keeps its name, its signature and its caller rule (own person or site admin, otherwise false). Its answer becomes: the switch is on, or `has_paid_or_granted_premium`.
4. `reserve_askq_query` reads the switch first. With the switch on, every account gets the standard limit of 10 a day (owner, 2026-11-29), paid and granted accounts included. With the switch off, it calls `has_paid_or_granted_premium` and keeps today's rule: 50 a day for a paid or granted account, 10 for everyone else. More AskQ questions is then the natural thing for a later paid tier to sell.
5. A second migration, shipped with the app changes, sets `premium_included = true`. Until that row changes, every step above is a no-op.

**[ADDED] Details the migrations must hold to.**

- Each migration runs in one transaction, so a failure leaves nothing half-applied.
- **[REVIEW] Writing the switch.** `guard_platform_settings_write` admits only a site admin's session, and a migration has none, so a plain `UPDATE` is refused even as `postgres`. The one-row migration uses the existing pattern from `20261129033100_myk9_1957_stripe_nightly_reconcile.sql`: `SET LOCAL ROLE service_role;` before the update and `RESET ROLE;` after it. SQL tests that set the switch at the top of their transaction do the same, and reset the role before they test what an ordinary user may do.
- A missing settings row or an empty value reads as **off**. The helper never errors, because row-level policies call it.
- Both functions stay `STABLE`, `SECURITY DEFINER` and `search_path = ''`, as today. End with `NOTIFY pgrst, 'reload schema'`.
- The second migration refuses to run if any paid subscription is active (`exhibitor_profiles` with a paid tier and a future expiry). It raises an error and changes nothing. That turns "no paid subscriber when the switch goes on" from a checklist step into a guard. The linked database has none today. A database seeded with a paid test account would be blocked until that account is cleared, which is the intended behaviour.
- Regenerate the database types after the first migration, so the new column is typed in the app.

### Checkout (edge function)

`stripe-checkout` handles entry payments and subscriptions in one function (`apps/myk9show/supabase/functions/stripe-checkout/index.ts`). Only `handleSubscriptionCheckout` changes: it reads the switch on every request and refuses to open a subscription checkout while it is on. If the switch cannot be read, it refuses. A stale app or a hand-made request can then never charge for something that is free.

Because the refusal reads the switch rather than a deploy-time setting, the refusal takes effect at the instant the switch row changes. That is what "the switch and the checkout refusal ship together" means in shape A: deploying the function in Phase 1 changes nothing while the switch is off, and turning the switch on turns the refusal on in the same transaction.

Entry checkout is not touched. The customer portal, plan changes and the subscription webhook are not touched, so an account that somehow holds a paid subscription can still cancel it.

**[ADDED] What the person sees.** The refusal carries a reason code. An up-to-date app never reaches it, because the Pricing page redirects first. If it does arrive (the switch changed while the page was open), the app sends the person to `/fees` with the message "Everything is included with your account. There is nothing to pay for." An out-of-date app shows its existing "Could not start checkout" message. Nobody is charged in either case.

### App

1. **One read of the switch.** A small hook reads `premium_included` from `platform_settings`, signed in or signed out. Only a successful read is ever "off"; a failed read with nothing remembered leaves the switch unknown, and paid surfaces stay hidden behind a neutral "checking" line (owner decision 2026-12-03, PR #4790).
2. **The resolver gains a source.** `resolveEntitlement` (`apps/myk9show/src/features/entitlement/`) takes the switch as an input. Order: active paid subscription, then active grant, then `included`, then expired or free. `included` is Premium, active, with no end date and no billing. `EntitlementSource` gains `'included'`, so the compiler lists every screen that must handle it.
3. **The locks need no change.** `BlurGate` and `PremiumReadOnlyNotice` already disappear for any Premium account. With the switch on, every account is one.
4. **Remember the last answer on the device.** The entitlement read is online-only. Today a failed read shows the lock. With the switch on, that would put "Upgrade to Premium" in front of every exhibitor with a weak signal at a show. So the app stores the last known value of the switch on the device and uses it when a fresh read is not available. Saving a record still needs a connection, as it does today.
5. **[ADDED] The remembered value cannot unlock a save.** It is one site-wide true-or-false, not account data, so it is safe to keep across sign-out. Premium display and controls follow it like a fresh read; someone who edits it on their own device unlocks nothing, because the server decides every save and a refused save shows the form's existing "could not be saved" error (owner decision 2026-12-03).
6. **[ADDED] While the read is in flight.** The Pricing page shows a neutral loading state until the switch is known, so the paid plans never flash. The dog page already waits for the entitlement read before it draws a lock, and it waits for the switch the same way.
7. **[ADDED] The Analytics trial.** `useSubscriptionGate` reports "in trial" for any account that is not paying. While the switch is on it must report false, or the Analytics page would show "You're exploring Premium Analytics free" with a pricing link on the day Analytics is turned on.

### What each screen does while the switch is on

| Screen                                        | Behaviour                                                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Dog page: Title Progress, Statistics          | Shown. No blur, no crown, no "Premium Feature".                                                           |
| Dog page: Health, Training, Pedigree          | Add and edit work. No read-only notice.                                                                   |
| Dog page: past results                        | Manual results can be added and edited.                                                                   |
| `/pricing-page`                               | Sends the visitor to `/fees`, signed in or signed out.                                                    |
| Account, Billing section                      | Hidden unless the account has a paid subscription.                                                        |
| `/subscription`                               | Never redirects. Paid promotion shows only when the switch is known off; a paid subscriber keeps billing. |
| AskQ panel                                    | Shows the standard limit. No "Upgrade for more queries" link.                                             |
| Analytics                                     | Still switched off for everyone (`features.analytics`). No trial banner when it is turned on.             |
| Site admin: Complimentary Premium on a person | Unchanged. Granting still works and still records who and why; it has no visible effect for now.          |
| Landing page and `/fees`                      | Unchanged. They already say "An account is free." and never mention Premium.                              |

### Does this duplicate an existing page?

No. Nothing is added: no page, sheet, dialog or admin toggle. The pricing address hands off to the existing `/fees` page.

### Turning Premium back on later

This gets its own `docs/plan-<topic>.md`, written when that day comes (owner, 2026-12-01). At minimum it will:

1. Finish the parked subscription issues (below).
2. Decide what happens to records people made for free. The existing downgrade rule would make them read-only for anyone who does not pay: view, export and delete, but no add or edit.
3. Write and run a paid-mode browser walk. This plan deliberately leaves paid mode with unit and SQL tests only.
4. Set `premium_included` to false. This is a change to production data and needs the owner's go-ahead each time.

No deploy is needed for step 4. The app follows the switch within five minutes.

### [ADDED] Rolling back

- **After Phase 1.** Nothing to roll back in behaviour: the switch is off and production acts as before. If the migration itself is faulty, a follow-up migration restores the previous body of `has_effective_premium_access`, which is kept word for word in `has_paid_or_granted_premium`.
- **After Phase 2.** Setting `premium_included` to false restores paid behaviour everywhere within five minutes, with no deploy. Records created while it was on are kept. Their owners can still view, export and delete them, and cannot add or edit until the switch is on again.
- **A bad app deploy.** Roll the frontend back as usual. An older app treats the switch as off and shows the locks, while the server still allows the writes. That is untidy but loses nothing.

All owner decisions are recorded (see above). None is open.

## Non-goals

- Deleting subscription tables, edge functions, Stripe products or the Pricing page.
- A site-admin screen to flip the switch.
- Any change to the platform fee on entries, or to entry checkout.
- Turning Analytics on.
- A pet-owner landing page.

## Phases

Money work with a migration: its own branch and PRs, never batched with other work. Before starting, run `pnpm qa:inflight` and check Linear for In Progress issues on these paths.

### Phase 1: the server learns the switch (PR 1)

- The first migration (steps 1 to 4 above). Load the `db-push` skill first. The switch ships **off**.
- The checkout refusal in `handleSubscriptionCheckout`.
- SQL and function tests (see Testing).
- `docs/entitlement-operations.md`: what the switch is, how to read it, and the cutover checklist (Phase 2) for turning it on in any environment.
- **[ADDED] Checks before writing the migration.**
  - Count accounts with no linked person record. If any of them owns a dog, stop and raise it on MYK9-2598: the helper would still answer false for them.
  - Read the suites that already pin `platform_settings` grants and shape (`schema_security_invariants_test.sql`, `pre_rule_table_grants_test.sql`, `myk9_781_platform_settings_singleton_test.sql`) and update whatever lists its columns or `anon` grants.
  - Read `supabase/functions/ask-myk9show` and `supabase/functions/_shared/askq` for a daily limit of their own. Not checked yet. If one exists, it must take its number from `reserve_askq_query`.

Done when: with the switch off, the existing SQL suite passes unchanged. With the switch on inside a test transaction, a plain account can write to all ten tables.

After merge: `supabase db push`, then deploy the checkout function. Both need the owner's confirmation. **[REVIEW]** The function's source is under `apps/myk9show/supabase/functions`, not the root, and every function here deploys without JWT verification (it checks auth itself). From the worktree root:

```bash
bash scripts/supabase.sh functions deploy stripe-checkout --workdir apps/myk9show --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt
```

Then, before going on, send one authenticated entry-checkout request in the authorized test environment and confirm it still opens a session: this function also takes every entry payment. Production otherwise behaves exactly as before.

### Phase 2: the app follows the switch (PR 2)

- The hook, the resolver's `included` source, and the remembered last answer.
- The screens in the table above.
- AskQ panel reads its limit from the server's answer, not from the Premium flag.
- The `// INTENT:` comments in `PricingPage.tsx` and `featureUtils.ts` describe the paid tier. Add that they apply while the switch is off. The owner's decision on MYK9-2598 is the approval for that edit.
- `CONTEXT.md`: one glossary line for the exhibitor Premium tier and the switch, beside the existing note that "Premium" also means the printable prospectus.
- `openspec/specs/exhibitor-dog-management/spec.md`: the "Upgrade teaser navigates to pricing" requirement applies while the switch is off. Add the included-mode requirement beside it.
- `apps/myk9show/public/legal/terms-of-service.md`: section 4.3 and the "Subscriptions" refund line say that premium features are currently included with every account at no charge, and that we will give notice before any paid subscription is introduced. Update the terms' "last updated" date. The owner approves the wording on the PR.
- The one-row migration that turns the switch **on**.

#### Cutover (shape A), recorded on MYK9-2598

A Checkout tab opened before the switch can still be paid after it: completing a hosted Stripe session does not call `handleSubscriptionCheckout` again. Shape A handles that with one operator sitting, in this order:

1. **Before the push:** list Stripe subscriptions with status `active`, `past_due` or `trialing` (the same set `_shared/existingSubscriptionGuard.ts` blocks on). Confirm there are none. If there is one, stop: a person settles it first, and any refund needs their approval, as always.
2. **Push the one-row migration.** The switch and the checkout refusal turn on together. Its guard still refuses if a paid subscription is recorded in `exhibitor_profiles`.
3. **First sweep, straight after the push.** List open Checkout Sessions with `mode=subscription` and expire each one (`checkout.sessions.expire`). This closes every tab that was already open, so none stays payable while the operator waits. Sessions with `mode=payment` are entry payments and are left alone.
4. **Wait 10 minutes, then sweep again.** A checkout request that read the switch as off just before step 2 can still be creating its Stripe session after the first sweep. No edge function request runs longer than Supabase's wall-clock limit (well under 10 minutes), so after the wait every pre-switch request has finished and no new one can start. Repeat step 3 the same way; this second list is complete.
5. Re-run the step 1 list and confirm it is still empty. A session paid in the minutes between steps 1 and 3, or a late session paid before step 4, would show here; a person settles it.

`docs/entitlement-operations.md` carries the same five steps as the checklist for turning the switch on in any environment.

Done when: the unit suite passes shuffled, and the browser walk passes against a database with the switch on.

After merge: `supabase db push` (owner's confirmation), then the next Deploy myK9Show run. Either order is safe. An app that cannot read the column treats the switch as off.

### Phase 3: verify and close

- The browser, offline, database and checkout checks under Testing, each recorded on MYK9-2598.
- Read the four subscription issues in full and propose a disposition on each (below).
- Flip this plan to `Complete` and move it to `docs/archive/`.

## Testing

Write the assertion first and watch it fail before touching the implementation, for every value-sensitive case below.

**SQL (`supabase/tests/`, runs in CI only).** Extend `subscription_entitlement_grants_test.sql` and `askq_quota_reservation_test.sql`.

- **[ADDED]** Each suite sets the switch itself at the top of its transaction, from Phase 1 on. Once the second migration lands, the test database has the switch on, and a suite that relied on the database's value would quietly stop testing paid mode.
- Switch off: every existing assertion is unchanged.
- **[ADDED]** Settings row missing or value empty: the helper answers as if off and does not error.
- **[ADDED]** The second migration raises and changes nothing when an active paid subscription exists, and succeeds when none does.
- Switch on: a plain account can insert and update on each of the ten tables for its own dog.
- Switch on: it still cannot write to another person's dog. Ownership is not weakened.
- Switch on: asking about another person's id still returns false for a non-admin.
- Switch on: `anon` still cannot execute either function.
- Switch on: every account's AskQ limit is 10 a day. An account with an active grant, and one marked paid, is refused its eleventh question.
- Switch off: an account with an active grant gets 50 a day; a plain account gets 10.
- Run each guard as a known-answer check in both directions.

**Checkout function.**

- Switch on: subscription checkout is refused with a clear reason.
- Switch unreadable: refused.
- Switch off: subscription checkout opens as today.
- Entry checkout behaves the same with the switch on, off and unreadable.

**Unit (vitest, custom render).**

- `resolveEntitlement`: included alone; included with an active paid subscription resolves to paid; included with an active grant resolves to the grant; included with an expired grant resolves to included, not expired.
- `useSubscriptionGate` and `useEntitlement`: a failed fresh read with a remembered "on" shows no lock; with nothing remembered the switch is unknown: no lock, no upgrade copy, no trial banner.
- `PricingPage`: redirects to `/fees` signed in and signed out while on; renders the plans while off.
- **[ADDED]** `PricingPage`: shows the neutral loading state, never the plans, while the switch is unknown. A checkout refusal with the included reason code sends the person to `/fees` with the message.
- **[ADDED]** `useSubscriptionGate`: "in trial" is false while the switch is on.
- **[ADDED]** A remembered "on" with a fresh read that says "off" shows the locks again. The fresh read wins.
- Account and `/subscription`: Billing hidden while on, shown for a paid account.
- `AskQPanel`: no upgrade link while on; the limit shown is the server's.
- Whole app suite once with `pnpm vitest run --sequence.shuffle`. The remembered value is state outside the module, so run the whole suite shuffled six times.

**Browser specs (Playwright).** Seven specs under `apps/myk9show/src/test/e2e/` expect the paid lock or open the Pricing page: `slice3b-entitlement-transition-evidence`, `slice2-dog-workspace-evidence`, `slice5-cross-surface-reconciliation`, `slice5-journey-matrix`, `slice5-a11y-keyboard`, `slice5-runtime-cleanliness` and `a11y-smoke`. The switch is one row for the whole database, so a spec cannot hold it off while other specs run against the same database. Rewrite the affected steps to assert included mode. No spec sets the switch off, and no paid-mode browser spec is added (shape A). Paid mode's coverage is the unit and SQL tests above. Not checked: whether any of these specs runs against a database of its own.

**Browser walk (`verify:browser`), phone and desktop, as a plain exhibitor with no subscription and no grant.**

- Add a vaccination, a training entry, a pedigree ancestor and a manual result. Edit each.
- Title Progress and Statistics are visible.
- No screen shows "Upgrade to Premium", "Premium Feature", a blurred panel or the read-only notice.
- `/pricing-page` lands on `/fees`, signed in and signed out.
- Account has no Billing section. `/subscription` stays on `/subscription` and shows "Premium is included with your account." with no plan promotion.
- AskQ shows the standard limit and no upgrade link.

**Offline (`verify:offline`).** Load a dog page online, go offline, reload. Title Progress and Statistics show no lock and no upgrade prompt.

**Applied database (`verify:database`), after each push.**

- `premium_included` has the expected value.
- `pg_policies` still shows 20 policies using the helper.
- `pg_proc.proacl` shows no client role can execute `has_paid_or_granted_premium`.
- `pg_attribute.attacl` shows `anon` can read the new column and no other new column.

**Checkout (`verify:checkout`), in the authorized test environment.** A subscription checkout request is refused with the switch on.

- **Cutover with a session already open.** In test mode, with the switch off, open a subscription Checkout Session and an entry-payment session. Run cutover steps 1 to 3. Confirm the subscription session is expired by the first sweep, before any wait, and can no longer be paid; a new subscription request is refused; and the entry-payment session is still open. Finish steps 4 and 5 and confirm the entry-payment session still completes.
- **Cutover with a request in flight.** In test mode, start a subscription checkout request that is held (a test-only delay in the function) until after the first sweep, so it creates its session after step 3. Run step 4 and confirm that late session is listed and expired by the second sweep.
- **[REVIEW] Entry checkout after the function deploy:** an authenticated entry-checkout request opens a session.

**Review.** The review tier will be `independent`: the other harness reviews each PR at its head.

## Risks

- **A paid subscriber while the switch is on.** They would be paying for something free. There are none today, and the checkout refusal stops new ones the instant the switch is on. The two sweeps close open tabs; cutover steps 1 and 5 catch anyone already charging and a tab paid mid-cutover. Refunds need a person's approval, as always.
- **An old app version after the switch.** It shows the locks until it updates, and its Subscribe button gets the server's refusal. Nobody is charged.
- **An account with no linked person record.** The helper answers false for it, as it does today. Before Phase 1, count such accounts and confirm none of them owns a dog.
- **Charging later.** Re-locking free features makes existing records read-only for people who do not pay. That is the cost of this decision, already accepted.
- **[ADDED] The switch changes while someone is editing.** Turning it off mid-edit means their save is refused. They see the form's existing save-failed message, and the read-only notice appears within five minutes. This only happens on a deliberate change by the owner, so no extra handling is planned.
- **[ADDED] Speed.** The helper gains one read of a one-row table. The policies call it inside a sub-select, so it runs once per statement, not once per row. The app adds one small request per session, refreshed every five minutes. No index or cache is needed.
- **Paid mode's browser coverage.** None while the switch is on (shape A). Paid mode keeps its unit and SQL tests; the plan for turning Premium back on writes its own browser walk. Accepted by the owner on 2026-12-01.

## [ADDED] Validation Profile

- Risk: high
- Validation: full
- Rationale: the change adds a migration, alters the function behind 20 row-level policies and touches the checkout function, so it gets the full ladder and an independent review.

## The four open subscription issues

Proposals only. Each issue is read in full before any label or status changes, and parking is the owner's call.

| Issue     | Title, short                                                 | Proposal                                                                                         |
| --------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| MYK9-2449 | Two checkout sessions can both complete                      | Code already merged, In Review. Finish its acceptance check or park it; do not leave it between. |
| MYK9-2596 | Subscribe Now returns 500 in test mode                       | Park until Premium is charged again.                                                             |
| MYK9-2497 | Second subscription for one customer queues a refund request | Park until Premium is charged again.                                                             |
| MYK9-2436 | Connect and subscription webhooks, retry of superseded event | Do not park whole. The Connect half serves entry payments. Only the subscription half can wait.  |

## Acceptance criteria

- A signed-in exhibitor with no subscription and no grant can add and edit health records, training entries, pedigree and manual results, and sees title tracking and statistics.
- No screen shows "Upgrade to Premium", the blurred lock, or the read-only records notice, online or offline.
- The Pricing page and Subscribe button cannot be reached, and the server refuses a subscription checkout.
- AskQ enforces 10 questions a day for every account.
- With the switch off, behaviour is exactly today's, proven by the unchanged SQL suite and the paid-mode unit tests.
- No subscription in `active`, `past_due` or `trialing` exists when the switch is turned on, and no subscription Checkout Session is left open after it.
- The terms of service no longer describe Premium as a paid subscription while the switch is on.
