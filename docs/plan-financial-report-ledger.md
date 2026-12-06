# Financial Report: money from the entry form ledger, sections by who paid

> **Status:** Active

Tracking: MYK9-2723 shipped (#4766, with the replicated-read follow-up #4773). MYK9-2710 is parked until after the mock shows.

Follows MYK9-2708 (PR #4725, merged after a convergence stop). This is money work: no batching, and every PR gets an independent review.

## Owner decision (2026-12-02): option (b), narrow

- **Build now: MYK9-2723 only.** The report is sectioned by who paid and gains a CLASS column. It is display only, with no money-math change, and the show total stays $510.
- **Parked: MYK9-2710, the ledger rewrite,** until after the mock shows. No `financial_report_forms` migration, no `formMoney.ts` and no Trial financials change before then. The design below is kept for when it comes back.
- **Known gap during the mock shows.** When a form is paid by a different method than its entries record, the Payment Method Breakdown splits cash and check wrongly. On the practice show, form MK9-000371 makes it read Cash $210 / Check $180 against a cash box of $240 / $150. The totals are right, and the ledger (`show_payments`) is the source of truth.

## Why this is a plan, not a patch

The printable Financial Report had two money fixes in one week. In round 2, #4725 tried to share a form's desk refund out among its entries. Review failed it three ways: the refund landed on the wrong trial, a repay printed phantom refunds, and an unpaid sibling took the refund. The fault is in the shape, not in one line of code.

## The existing design, and why it is that way

- **One line per entry, summed.** `calculateFinancialReportTotals` (`components/reports/financialReportTotals.ts`) builds a line per entry with `buildFinancialReportLine` and adds the lines up. It dates from 2026-07-08 (`53a8e09745`), when all money lived on the entry. `9524b3852f` only added the form's `payment_status` as a fallback.
- **The money then moved to the entry form, and the report never followed:**
  - `show_payments` (MYK9-677) has one signed row for each cash or check payment, refund or reversal.
  - The cascade (MYK9-773/1961) stamps desk-paid entries `refunded` with no amount, unpaid siblings included.
  - Card money (MYK9-1637) is held per entry. `card_paid` means "succeeded Stripe order and no refund stamp", so it is false once Stripe refunds even part of an entry. `card_covered_cents` counts deleted entries too.
  - "Paid in Full: Online" (`mark_enrollment_paid_online`) sets `paid_online` and writes no money column and no ledger row.
- **Removed dogs.** MYK9-54 made the report a "fee book" that left removed dogs out. MYK9-2708 (owner option 1) put their money back in, while keeping them out of the entry count. `hasOwnMoney` exists only because an entry cannot say what a desk-paid dog kept.
- **Sections follow the handler.** Sections are keyed by `line.entry.handler`, the person who runs the dog, not the payer.
- **The report covers the whole show only.** `reportRegistry.ts` gives it `scopes: ['show']`. The trial views are its Trial Breakdown and the on-screen Trial financials.
- **The reads are not complete enough for money.**
  - Reports reads entries through `entries/reads.ts`, and `isLiveEntry` drops deleted rows.
  - `loadEnrollmentFinancialsMap` selects only `id, payment_status`.
  - That read returns an empty map when it fails, so a failed read looks like "no forms".
- **Units.** `total_amount` and `card_covered_cents` are cents. `paid_amount`, `refund_amount`, `show_payments.amount` and `entry_fee` are dollars.

On practice show `b46af698`, the totals are right: Collected $540, Refunded $30, Net $510. The method split is wrong: Cash $210 / Check $180, against a cash box holding Cash $240 / Check $150. The reason is Cara Evans's form MK9-000371: two $30 cash rows, while Mabel's entry says `check`.

## Build now: sections by who paid (MYK9-2723)

- One section per payer. The payer is the person on the entry form (`enrollments.handler_id`) the money sits on, resolved by id, even when someone else paid the form's payment link. An entry with no form falls back to its own handler.
- Each line gains a CLASS column, for example "Interior Novice B".
- Each line keeps its money columns, and the summary and the Payment Method Breakdown keep today's math. Only the grouping changes, so every total is unchanged.
- A handler who paid nothing gets no section.
- Both report read paths carry `handler_id` and the payer's name: the replicated read and the PostgREST fallbacks.

**Do nothing, or link to what exists?** No other page lists a payer's money by person. A secretary checking one person's checks against the report needs that money under that person, so the change is needed. It is grouping and one column, with no new page.

## Parked for MYK9-2710 (after the mock shows)

Not to be built before the owner releases MYK9-2710.

### Proposed shape

**One money read for the whole show, separate from the printed lines.** A read-only, server-side read, `financial_report_forms(show_id)`, returns one row per form. Entries with no form (desk late entries, card entries waiting for the checkout sync) each come back as a one-entry form. Each row carries:

- **Desk money by method.** The `show_payments` amounts, summed by method with their signs as stored. A reversal of a refund is positive. The form's `paid_amount - refund_amount` is the check. A refund with no method appears as "Refunded another way". Any other gap appears as "Not split by method".
- **Card money.** Collected is the fee of every entry a succeeded Stripe order lists, deleted entries and Stripe-refunded entries included. Refunded is the entries' Stripe refund stamps. A $30 charge with a $10 refund reads as $30 collected, $10 refunded, $20 net.
- **Marked paid online.** For a `paid_online` form, the amount the desk and card money do not cover, so a real Stripe receipt is never counted twice.
- **Owed and outstanding at form level.** Owed is `total_amount / 100`. Outstanding is owed less money received, not each pending dog's full fee. A $20 payment on a $60 form reads $40 outstanding.
- **The payer** (`enrollments.handler_id`) and its name, plus the trials the form's entries are in. The read runs over the whole show, so a form that spans trials is known whatever is printed.

The read either succeeds or the report prints this in place of the money: "Money totals need a connection. Reconnect and open the report again." It never prints $0 from a missing read.

**Forms that span trials, in the Trial Breakdown and Trial financials.**

1. _Split by fee share._ Every trial adds up, but the split is invented. That is the round-2 failure in a new place.
2. _Count each form once, whole, apart_ (recommended). A trial row holds the money of forms whose entries are all in that trial. Forms that span trials go to one extra row, "Covers more than one trial", so the rows still sum to the show total.

### Do nothing, delete, or link: weighed

- **Do nothing.** The cash and check split is wrong whenever a form is paid by a different method than its entries record. A dog refunded at the desk is still missing from the report. A secretary closing out hits both. Rejected.
- **Link to what exists.** Nothing else gives whole-show money by method:
  - Entry Forms shows each form's money, but no totals and no split.
  - The Show Closeout card counts show-day cash and check only.
  - Club Payments covers card money only.
  - The Payout Ledger page is for site admins only.
- **Delete the method breakdown.** Pointing to the Closeout card would lose money paid before the show, unless that card grows.
- **Conclusion.** Fix the report, and have Trial financials use the same read. Delete `hasOwnMoney` and the cascade special cases.

### Owner decisions (open until 2710 returns)

1. **Collected, Refunded, Outstanding and Net move from each line to a footer under each form.** Recommend yes: desk money and balances are not recorded per dog.
2. **Trial views use option 2: each form counted once, whole, with spanning forms in their own row.** Recommend option 2.
3. **The payer is the person on the form, even when someone else paid the form's payment link.** Recommend yes.
4. **Trial financials reads the same form-money read.** Recommend yes. The alternative is to drop its money figures and link to the report.
5. **Offline, the money totals say they need a connection.** Recommend yes.
6. **The Financial Report stays whole-show only.** Recommend yes: the trial views cover a single trial, and no trial selector is added.
7. **"Paid in Full: Online" money prints as its own "Marked paid online" row, not under Online.** Recommend yes: Online must match the Stripe payout.
8. **The money comes from one read-only server function, not three client reads stitched together.** Recommend the server function: a single read that either succeeds or fails, and covers deleted and formless entries. It is a migration, so it is its own PR.
9. **A refund for one class on Pulls (MYK9-2736) is written to the form's payment record, with a note of which dog it was for, and not only on the dog's entry.** Recommend yes: then the report counts it once, at the form, and still names the dog. Decide this with MYK9-2736, before either is built. It needs a small database change in 2736.

### PR sequence when it returns (each can merge alone)

1. **Migration:** `financial_report_forms(show_id)`, read-only, with explicit grants (secretary of the show and site admin), plus SQL behavioral tests.
2. **Client module** `features/financial/formMoney.ts`: the summary, the method breakdown, trial rollups and form footers built from the read. Tests only, no screen change.
3. **MYK9-2710:** the report uses the module. Delete `hasOwnMoney`, the cascade rule in `isLineOnFinancialReport` and the per-line money columns. Rewrite `financialReportParity.test.ts`.
4. **Trial financials** uses the module.

### How it relates to MYK9-2725 and MYK9-2736 (added 2026-12-04)

- **MYK9-2725 (keep an entry paid when the form's money covers it).** This plan does not depend on it. The proposed read takes desk money from the form (`paid_amount`, `refund_amount`) and from `show_payments`. It never reads an entry's payment status for money. Either can ship first.
  - If 2725 ships first, today's report does not change. For a desk entry, the report lets a pending form's status win over the entry's own (`resolveEffectivePaymentStatus`, `components/reports/financialReportTotals.ts:141`). So a covered entry on a part-paid form still prints as outstanding until 2710 lands.
  - 2725 must not change that rule to "fix" the report. Doing so would move fees from outstanding to collected per line, which is the per-entry patching this plan replaces.
  - Both are migrations on the same money core, so they are reviewed one at a time, never batched.
- **MYK9-2736 (a desk refund or a no-refund decision for one class on Pulls).** It is being planned in parallel, and the two share one decision: where a one-class desk refund is written.
  - Today a `show_payments` row has exactly one parent, the form or the entry (`show_payments_one_parent`, `20260925181937_myk9_677_show_payments_ledger.sql:115`). "Payment Due" reverses only the rows whose parent is the form. So `entry_id` alone cannot tag the dog: a row parented to the entry would survive a Payment Due and leave the ledger negative.
  - Proposed for 2736: the refund row stays parented to the form (so it is in `refund_amount` and in the reversal) and gains a separate "refund for this class" field. The form's other classes are not stamped `refunded`.
  - Then this plan's read returns two things: the form's money by method, as before, and a list of class refunds (entry, amount, method). The list only labels the dog's line. It never adds to the form's total a second time.
  - If 2736 instead writes the refund only on the entry, this read must add entry refunds as a second desk source, which repeats the round-2 failure. See decision 9.

### Codex round-2 points to fold in when it returns

1. A fully refunded Stripe order moves from `succeeded` to `refunded`, so card collections must include both settled statuses.
2. Outstanding is floored at zero per form before summing, so one form's surplus cannot cancel another's debt.
3. "Marked paid online" has no recorded amount. Either store the amount when it is marked (a schema change), or print "amount not recorded". Never estimate it from the current balance.
4. Card entries still waiting for the checkout sync need an "unknown payer" section, with the amount owed taken from the entry.
5. Refunds made in the Stripe dashboard are recorded on the order but not stamped on entries. Show the unmatched amount separately.

## Testing phase, gated per step

- **Now, MYK9-2723 (practice show `b46af698`):**
  - Tucker sits under Gina Jones, not Hal Jones.
  - Both of Mabel's Sunday entries sit under Cara Evans. Dan Fox has no section.
  - Rosie sits under Dave Green, not Kim Green.
  - madeup's Monday Interior and Container lines read as two classes.
  - Summary still Collected $540, Refunded $30, Net $510.
  - A unit test with a handler who is not the payer.
- **Parked steps, when MYK9-2710 returns. Migration and module (SQL and unit fixtures, assertion first, each run red before the fix):**
  - Show net equals the sum over forms. No footer prints a refund the form did not give.
  - Cascade cases: part refund; refund then repay; unpaid sibling.
  - Partial payment: $20 on $60 reads $40 outstanding.
  - Payment, then a refund on a later date, then "Payment Due": the breakdown reads $0.
  - Cash paid against entries that say check.
  - A refund with no method.
  - Stripe refunds: partial ($30, $10, $20) and full.
  - A deleted card-paid entry.
  - Formless entries: a card entry before its checkout sync, and a desk late entry.
  - "Paid in Full: Online", with and without a Stripe order.
  - A form spanning Sunday and Monday.
  - A one-class refund (MYK9-2736) on a two-dog form: only that dog's line is labelled, and the form total counts the refund once.
  - A one-class refund, then "Payment Due": the ledger nets to zero.
  - A failed read shows the connection message.
- **Parked: the report uses the module (practice show):**
  - Cash $240 and Check $150 (not $210 and $180).
  - Online: $150 collected, $30 refunded.
  - Collected $540, Refunded $30, Net $510.
  - MK9-000371's footer reads Cash $60.
- **Parked: Trial financials:** it matches the Trial Breakdown for Sunday and Monday.
- **Every step:** the full suite run shuffled once, and `pnpm typecheck`.
