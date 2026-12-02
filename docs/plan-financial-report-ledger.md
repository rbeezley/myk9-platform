# Financial Report: money from the entry form ledger, sections by who paid

> **Status:** Active

Tracking: MYK9-2710, MYK9-2723

Follows MYK9-2708 (PR #4725, merged after a convergence stop). This is money work: no batching, and every PR gets an independent review.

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

## Proposed shape

**One money read for the whole show, separate from the printed lines.** A read-only, server-side read, `financial_report_forms(show_id)`, returns one row per form. Entries with no form (desk late entries, card entries waiting for the checkout sync) each come back as a one-entry form. Each row carries:

- **Desk money by method.** The `show_payments` amounts, summed by method with their signs as stored. A reversal of a refund is positive. The form's `paid_amount - refund_amount` is the check. A refund with no method appears as "Refunded another way". Any other gap appears as "Not split by method".
- **Card money.** Collected is the fee of every entry a succeeded Stripe order lists, deleted entries and Stripe-refunded entries included. Refunded is the entries' Stripe refund stamps. A $30 charge with a $10 refund reads as $30 collected, $10 refunded, $20 net.
- **Marked paid online.** For a `paid_online` form, the amount the desk and card money do not cover, so a real Stripe receipt is never counted twice.
- **Owed and outstanding at form level.** Owed is `total_amount / 100`. Outstanding is owed less money received, not each pending dog's full fee. A $20 payment on a $60 form reads $40 outstanding.
- **The payer** (`enrollments.handler_id`) and its name, plus the trials the form's entries are in. The read runs over the whole show, so a form that spans trials is known whatever is printed.

The read either succeeds or the report prints this in place of the money: "Money totals need a connection. Reconnect and open the report again." It never prints $0 from a missing read.

**Sections by who paid (MYK9-2723).**

- One section per payer. Each line gains a CLASS column, for example "Interior Novice B".
- Lines keep Gross, Discount and Status. Collected, Refunded, Outstanding and Net move to a footer under each form, for example: "Paid at the desk: Cash $60.00, Check $0.00. Refunded: $0.00. Paid by card: $30.00. Still owed: $0.00. Net: $90.00".
- A handler who paid nothing gets no section.
- The summary and the Payment Method Breakdown are sums over forms. The breakdown rows are Cash, Check, Online, Marked paid online, Refunded another way and Not split by method, each shown only when it is not zero.

**Forms that span trials, in the Trial Breakdown and Trial financials.**

1. _Split by fee share._ Every trial adds up, but the split is invented. That is the round-2 failure in a new place.
2. _Count each form once, whole, apart_ (recommended). A trial row holds the money of forms whose entries are all in that trial. Forms that span trials go to one extra row, "Covers more than one trial", so the rows still sum to the show total.

## Do nothing, delete, or link: weighed

- **Do nothing.** The cash and check split is wrong whenever a form is paid by a different method than its entries record. A dog refunded at the desk is still missing from the report. A secretary closing out hits both. Rejected.
- **Link to what exists.** Nothing else gives whole-show money by method:
  - Entry Forms shows each form's money, but no totals and no split.
  - The Show Closeout card counts show-day cash and check only.
  - Club Payments covers card money only.
  - The Payout Ledger page is for site admins only.
- **Delete the method breakdown.** Pointing to the Closeout card would lose money paid before the show, unless that card grows.
- **Conclusion.** Fix the report, and have Trial financials use the same read. Delete `hasOwnMoney` and the cascade special cases.

## Owner decisions needed

1. **Collected, Refunded, Outstanding and Net move from each line to a footer under each form.** Recommend yes: desk money and balances are not recorded per dog.
2. **Trial views use option 2: each form counted once, whole, with spanning forms in their own row.** Recommend option 2.
3. **The payer is the person on the form, even when someone else paid the form's payment link.** Recommend yes.
4. **Trial financials reads the same form-money read.** Recommend yes. The alternative is to drop its money figures and link to the report.
5. **Offline, the money totals say they need a connection.** Recommend yes.
6. **The Financial Report stays whole-show only.** Recommend yes: the trial views cover a single trial, and no trial selector is added.
7. **"Paid in Full: Online" money prints as its own "Marked paid online" row, not under Online.** Recommend yes: Online must match the Stripe payout.
8. **The money comes from one read-only server function, not three client reads stitched together.** Recommend the server function: a single read that either succeeds or fails, and covers deleted and formless entries. It is a migration, so it is its own PR.

## PR sequence (each can merge alone)

1. **MYK9-2723:** sections by payer, and the CLASS column. Add `handler_id` and the payer name to both report read paths (the replicated read and the PostgREST fallbacks), resolving the payer by id. The money math is unchanged.
2. **Migration:** `financial_report_forms(show_id)`, read-only, with explicit grants (secretary of the show and site admin), plus SQL behavioral tests.
3. **Client module** `features/financial/formMoney.ts`: the summary, the method breakdown, trial rollups and form footers built from the read. Tests only, no screen change.
4. **MYK9-2710:** the report uses the module. Delete `hasOwnMoney`, the cascade rule in `isLineOnFinancialReport` and the per-line money columns. Rewrite `financialReportParity.test.ts`.
5. **Trial financials** uses the module.

## Testing phase, gated per step

- **Step 1 (practice show `b46af698`):**
  - Tucker sits under Gina Jones, not Hal Jones.
  - Both of Mabel's Sunday entries sit under Cara Evans. Dan Fox has no section.
  - Rosie sits under Dave Green, not Kim Green.
  - madeup's Monday Interior and Container lines read as two classes.
  - Summary still Collected $540, Refunded $30, Net $510.
  - A unit test with a handler who is not the payer.
- **Steps 2 and 3 (SQL and unit fixtures, assertion first, each run red before the fix):**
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
  - A failed read shows the connection message.
- **Step 4 (practice show):**
  - Cash $240 and Check $150 (not $210 and $180).
  - Online: $150 collected, $30 refunded.
  - Collected $540, Refunded $30, Net $510.
  - MK9-000371's footer reads Cash $60.
- **Step 5:** Trial financials matches the Trial Breakdown for Sunday and Monday.
- **Every step:** the full suite run shuffled once, and `pnpm typecheck`.
