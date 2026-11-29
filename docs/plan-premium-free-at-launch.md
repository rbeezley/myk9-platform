# Premium is free for everyone at launch: one switch, subscription code kept (MYK9-2598)

> **Status:** Active

Linear: MYK9-2598. Owner decision on 2026-11-29. No code has been written.

## Why

The exhibitor Premium tier ($4.99 a month or $49 a year) locks title tracking, historical result entry, health records, the training journal, pedigree and statistics. Those are data-entry features. They keep an exhibitor using the app between shows, and the money is in entry fees, not subscriptions.

The owner decided to give these features to every account at launch, and to keep the subscription code switched off in case a paid tier returns.

## Owner decisions (2026-11-29)

- **Premium is free for everyone at launch, as a switch.** The subscription code stays in the repo and stays tested.
- **Rejected: delete the subscription code now.** Hard to undo, and a later paid tier would have to be rebuilt.
- **Rejected: keep Premium paid.** It puts a paywall on data entry and needs four open subscription issues finished before launch.
- **Rejected: a separate app for pet owners.** A pet-owner landing page into the same app can test that idea after launch.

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

Three things follow.

1. **Nobody is paying and nobody holds an active grant.** The switch changes no existing account's billing.
2. **Every Premium check goes through one function**, `public.has_effective_premium_access` (`supabase/migrations/20260724120000_subscription_entitlement_grants.sql`). The 20 policies guard inserts and updates on `vaccinations`, `medications`, `allergies`, `vet_visits`, `ofa_screenings`, `genetic_screenings`, `training_journal_entries`, `training_milestones`, `pedigree_ancestors` and `manual_results`. Changing that one function changes all of them. No policy is rewritten.
3. **The one other caller is AskQ.** `reserve_askq_query` gives 50 questions a day to Premium accounts and 10 to everyone else.

## Design

### The switch

One true-or-false setting on the existing site settings row: `platform_settings.premium_included`. That row already holds operator switches (`payouts_require_approval`, `stripe_livemode`).

- **On:** every signed-in account has Premium. Nothing can be bought.
- **Off:** today's behaviour, unchanged.

The setting is the only switch. The server reads it to allow writes. The app reads it to decide what to show. There is no second flag in the app's build, so the two cannot disagree for longer than the app's five-minute refresh.

### Server (one migration, then a one-row migration)

1. Add `premium_included boolean not null default false` to `platform_settings`. Grant `anon` read on that one column, the same way the fee columns are granted (`20260823160000_platform_settings_anon_fee_read.sql`), because the public pricing address needs it.
2. Move today's body of `has_effective_premium_access` (paid subscription or active grant) into a new function, `has_paid_or_granted_premium`. No client role may execute it.
3. `has_effective_premium_access` keeps its name, its signature and its caller rule (own person or site admin, otherwise false). Its answer becomes: the switch is on, or `has_paid_or_granted_premium`.
4. `reserve_askq_query` calls `has_paid_or_granted_premium`. With the switch on, everyone gets the standard daily limit, and a paid or granted account would still get the higher one. More AskQ questions is then the natural thing for a later paid tier to sell.
5. A second migration, shipped with the app changes, sets `premium_included = true`. Until that row changes, every step above is a no-op.

### Checkout (edge function)

`stripe-checkout` handles entry payments and subscriptions in one function (`apps/myk9show/supabase/functions/stripe-checkout/index.ts`). Only `handleSubscriptionCheckout` changes: it reads the switch and refuses to open a subscription checkout while it is on. If the switch cannot be read, it refuses. A stale app or a hand-made request can then never charge for something that is free.

Entry checkout is not touched. The customer portal, plan changes and the subscription webhook are not touched, so an account that somehow holds a paid subscription can still cancel it.

### App

1. **One read of the switch.** A small hook reads `premium_included` from `platform_settings`, signed in or signed out. A failed read counts as "off".
2. **The resolver gains a source.** `resolveEntitlement` (`apps/myk9show/src/features/entitlement/`) takes the switch as an input. Order: active paid subscription, then active grant, then `included`, then expired or free. `included` is Premium, active, with no end date and no billing. `EntitlementSource` gains `'included'`, so the compiler lists every screen that must handle it.
3. **The locks need no change.** `BlurGate` and `PremiumReadOnlyNotice` already disappear for any Premium account. With the switch on, every account is one.
4. **Remember the last answer on the device.** The entitlement read is online-only. Today a failed read shows the lock. With the switch on, that would put "Upgrade to Premium" in front of every exhibitor with a weak signal at a show. So the app stores the last known value of the switch on the device and uses it when a fresh read is not available. Saving a record still needs a connection, as it does today.

### What each screen does while the switch is on

| Screen                                        | Behaviour                                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Dog page: Title Progress, Statistics          | Shown. No blur, no crown, no "Premium Feature".                                                  |
| Dog page: Health, Training, Pedigree          | Add and edit work. No read-only notice.                                                          |
| Dog page: past results                        | Manual results can be added and edited.                                                          |
| `/pricing-page`                               | Sends the visitor to `/fees`, signed in or signed out.                                           |
| Account, Billing section                      | Hidden unless the account has a paid subscription.                                               |
| `/subscription`                               | Sends the visitor to `/account` unless the account has a paid subscription.                      |
| AskQ panel                                    | Shows the standard limit. No "Upgrade for more queries" link.                                    |
| Analytics                                     | Still switched off for everyone (`features.analytics`). No change.                               |
| Site admin: Complimentary Premium on a person | Unchanged. Granting still works and still records who and why; it has no visible effect for now. |
| Landing page and `/fees`                      | Unchanged. They already say "An account is free." and never mention Premium.                     |

### Does this duplicate an existing page?

No. Nothing is added: no page, sheet, dialog or admin toggle. The pricing address hands off to the existing `/fees` page.

### Turning Premium back on later

1. Finish the parked subscription issues (below).
2. Decide what happens to records people made for free. The existing downgrade rule would make them read-only for anyone who does not pay: view, export and delete, but no add or edit.
3. Run the paid-mode browser walk (see Testing).
4. Set `premium_included` to false. This is a change to production data and needs the owner's go-ahead each time.

No deploy is needed for step 4. The app follows the switch within five minutes.

## Questions for the owner

1. **AskQ daily limit for everyone.** Proposed: keep today's standard limit of 10 a day. It adds no cost, and a higher limit stays available to sell later. The alternative is 50 a day for everyone, today's Premium limit, at up to five times the cost per account.
2. **Founding members.** The database holds one grant in total and none is active, so nobody loses a perk today. Proposed: do nothing. The founding banner only appears for an active founding grant, so it stays out of sight.
3. **Terms of service.** Section 4.3 says premium features "may require a paid subscription". That stays true with the switch on. Proposed: leave it alone. The user guides in `apps/docs` do not mention Premium pricing, so they need no change.

`needs:decision` stays on MYK9-2598 until 1 and 2 are answered. Neither blocks Phase 1.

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
- `docs/entitlement-operations.md`: what the switch is, how to read it, and the checklist for changing it.

Done when: with the switch off, the existing SQL suite passes unchanged. With the switch on inside a test transaction, a plain account can write to all ten tables.

After merge: `supabase db push` and `supabase functions deploy stripe-checkout`. Both need the owner's confirmation. Production behaves exactly as before.

### Phase 2: the app follows the switch (PR 2)

- The hook, the resolver's `included` source, and the remembered last answer.
- The screens in the table above.
- AskQ panel reads its limit from the server's answer, not from the Premium flag.
- The `// INTENT:` comments in `PricingPage.tsx` and `featureUtils.ts` describe the paid tier. Add that they apply while the switch is off. The owner's decision on MYK9-2598 is the approval for that edit.
- `CONTEXT.md`: one glossary line for the exhibitor Premium tier and the switch, beside the existing note that "Premium" also means the printable prospectus.
- `openspec/specs/exhibitor-dog-management/spec.md`: the "Upgrade teaser navigates to pricing" requirement applies while the switch is off. Add the included-mode requirement beside it.
- The one-row migration that turns the switch **on**.

Done when: the unit suite passes shuffled, and the browser walk passes against a database with the switch on.

After merge: `supabase db push` (owner's confirmation), then the next Deploy myK9Show run. Either order is safe. An app that cannot read the column treats the switch as off.

### Phase 3: verify and close

- The browser, offline, database and checkout checks under Testing, each recorded on MYK9-2598.
- Read the four subscription issues in full and propose a disposition on each (below).
- Flip this plan to `Complete` and move it to `docs/archive/`.

## Testing

Write the assertion first and watch it fail before touching the implementation, for every value-sensitive case below.

**SQL (`supabase/tests/`, runs in CI only).** Extend `subscription_entitlement_grants_test.sql` and `askq_quota_reservation_test.sql`.

- Switch off: every existing assertion is unchanged.
- Switch on: a plain account can insert and update on each of the ten tables for its own dog.
- Switch on: it still cannot write to another person's dog. Ownership is not weakened.
- Switch on: asking about another person's id still returns false for a non-admin.
- Switch on: `anon` still cannot execute either function.
- Switch on: a plain account's AskQ limit is the standard limit. An account with an active grant gets the higher one.
- Run each guard as a known-answer check in both directions.

**Checkout function.**

- Switch on: subscription checkout is refused with a clear reason.
- Switch unreadable: refused.
- Switch off: subscription checkout opens as today.
- Entry checkout behaves the same with the switch on, off and unreadable.

**Unit (vitest, custom render).**

- `resolveEntitlement`: included alone; included with an active paid subscription resolves to paid; included with an active grant resolves to the grant; included with an expired grant resolves to included, not expired.
- `useSubscriptionGate` and `useEntitlement`: a failed fresh read with a remembered "on" shows no lock; with nothing remembered it shows the lock.
- `PricingPage`: redirects to `/fees` signed in and signed out while on; renders the plans while off.
- Account and `/subscription`: Billing hidden while on, shown for a paid account.
- `AskQPanel`: no upgrade link while on; the limit shown is the server's.
- Whole app suite once with `pnpm vitest run --sequence.shuffle`. The remembered value is state outside the module, so run the whole suite shuffled six times.

**Browser specs (Playwright).** Seven specs under `apps/myk9show/src/test/e2e/` expect the paid lock or open the Pricing page: `slice3b-entitlement-transition-evidence`, `slice2-dog-workspace-evidence`, `slice5-cross-surface-reconciliation`, `slice5-journey-matrix`, `slice5-a11y-keyboard`, `slice5-runtime-cleanliness` and `a11y-smoke`. The switch is one row for the whole database, so a spec cannot hold it off while other specs run against the same database. Rewrite the affected steps to assert included mode. Paid mode keeps its unit and SQL coverage, and its browser walk becomes step 3 of "Turning Premium back on later". Not checked: whether any of these specs runs against a database of its own.

**Browser walk (`verify:browser`), phone and desktop, as a plain exhibitor with no subscription and no grant.**

- Add a vaccination, a training entry, a pedigree ancestor and a manual result. Edit each.
- Title Progress and Statistics are visible.
- No screen shows "Upgrade to Premium", "Premium Feature", a blurred panel or the read-only notice.
- `/pricing-page` lands on `/fees`, signed in and signed out.
- Account has no Billing section. `/subscription` lands on `/account`.
- AskQ shows the standard limit and no upgrade link.

**Offline (`verify:offline`).** Load a dog page online, go offline, reload. Title Progress and Statistics show no lock and no upgrade prompt.

**Applied database (`verify:database`), after each push.**

- `premium_included` has the expected value.
- `pg_policies` still shows 20 policies using the helper.
- `pg_proc.proacl` shows no client role can execute `has_paid_or_granted_premium`.
- `pg_attribute.attacl` shows `anon` can read the new column and no other new column.

**Checkout (`verify:checkout`), in the authorized test environment.** A subscription checkout request is refused with the switch on.

**Review.** The review tier will be `independent`: the other harness reviews each PR at its head.

## Risks

- **A paid subscriber while the switch is on.** They would be paying for something free. There are none today, and the checkout refusal stops new ones. The operations doc gains a step: before turning the switch on in any environment, count paid subscribers and settle them first. Refunds need a person's approval, as always.
- **An old app version after the switch.** It shows the locks until it updates, and its Subscribe button gets the server's refusal. Nobody is charged.
- **An account with no linked person record.** The helper answers false for it, as it does today. Before Phase 1, count such accounts and confirm none of them owns a dog.
- **Charging later.** Re-locking free features makes existing records read-only for people who do not pay. That is the cost of this decision, already accepted.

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
- AskQ enforces the daily limit the owner chose, for every account.
- With the switch off, behaviour is exactly today's, proven by the unchanged SQL suite and the paid-mode unit tests.
- No paid subscription exists when the switch is turned on.
