# Financial Report: money from the entry form ledger, sections by who paid

> **Status:** Active

Tracking: MYK9-2710, MYK9-2723

Follows MYK9-2708 (PR #4725, merged after a convergence stop). Money work: no batch, independent review on every PR.

## Why this is a plan, not a patch

Two fixes to the printable Financial Report in one week, both money. Round 2 of #4725 tried to hand a form's desk refund out to its entries and failed review three ways (wrong trial, phantom refunds after a repay, an unpaid sibling took the refund). The cause is the shape, not the code.

## The existing design, and why it is that way

- `calculateFinancialReportTotals` (`components/reports/financialReportTotals.ts`) builds one line per entry with `buildFinancialReportLine` and sums the lines. It dates from 2026-07-08 (`53a8e09745`, "secretary financial closeout totals"). Back then all money lived on the entry, and `9524b3852f` only added the form's `payment_status` as a fallback.
- The money then moved to the entry form, and the report never followed:
  - `show_payments` (MYK9-677, 2026-09-25): one row per cash or check payment, refund or reversal. Method is cash or check only.
  - The entries cascade (MYK9-773, MYK9-1961): a form-level refund stamps every desk-paid entry `refunded` with no amount, unpaid siblings included. A later payment does not reopen them.
  - `card_covered_cents` (MYK9-1637, 2026-11-01): card money stays per entry (`entries.card_paid`, plus the Stripe refund stamp `entries.refund_amount`). Desk money is `enrollments.paid_amount - refund_amount`. Money received on a form = desk net + card.
- MYK9-54 (`docs/archive/superpowers/specs/2026-07-13-unified-financial-dashboard-design.md`) made the report a "fee book" that left removed dogs out. MYK9-2708's owner decision (option 1) reversed that for the printable report: all money is in, and removed dogs stay out of the entry count. `hasOwnMoney` keeps cascaded lines off because the entry cannot say what the dog kept.
- Sections are keyed by `line.entry.handler` (`FinancialReport.tsx`). The handler is the dog's runner, not the person who paid.
- Units: `enrollments.total_amount` and `card_covered_cents` are integer cents. `paid_amount`, `refund_amount`, `show_payments.amount` and `entries.entry_fee` are dollars (production, all paid forms). One conversion helper, tested in both directions.

Result on practice show `b46af698`: the totals are right (Collected $540, Refunded $30, Net $510). The split reads Cash $210 / Check $180, but the cash box holds Cash $240 / Check $150. Cara Evans's form MK9-000371 has two $30 cash rows, while Mabel's entry still says `check`. Tucker sits under his handler, Hal Jones.

## Proposed shape

**Unit of money = the entry form.** Entries stay as lines that say what was entered. Money is read once per form:

- **Desk money**, from the `show_payments` rows for that form, split by method. Payments are positive; refunds and reversals are negative.
  - The form columns are the check: the ledger sum must equal `paid_amount - refund_amount`.
  - A refund given back with no method (`method: null`, "some other way") is in `refund_amount` but not in the ledger. It prints as its own row, "Refunded another way".
  - Any other gap prints as "Not split by method". The report never hides a gap.
- **Card money**, per entry as today: collected when `card_paid`, refunded by the entry's own Stripe stamp. It is trustworthy per entry because only Stripe flows write it.
- **Form net** = desk net + card net. **Show net** = the sum over forms. A desk late entry whose ledger row names an entry and not a form counts as a one-entry form.

**Sections keyed by who paid (MYK9-2723, owner 2026-12-02).** The payer is the form's person (`enrollments.handler_id`, "the person who placed the order"). Each section lists the payer's dogs. The line table gains a CLASS column (element, level, section, e.g. "Interior Novice B"). Lines keep Gross, Discount, Outstanding and Status. Collected, Refunded and Net leave the lines and go to a footer under each form: "Paid at the desk: Cash $60.00, Check $0.00. Refunded: $0.00. Paid by card: $30.00. Net: $90.00". The section net is the sum of the payer's forms. A handler who paid nothing gets no section. The report total stays $510 on the practice show.

**Payment Method Breakdown:** Cash, Check, Online, Refunded another way, and Not split by method (only when non-zero). Every figure comes from the forms, so the rows sum to the summary.

**A form that spans trials, on a trial-scoped report** (and the Trial Breakdown):

1. _Split by fee share._ The trial gets its entries' share of the form's money. Every number adds up, but the split is invented. A $30 refund on a $60 two-trial form would land half on each trial, which is the round-2 failure in a new place.
2. _Count it once, whole, apart_ (**recommended**). A trial report adds a form's money to the trial net only when all of the form's entries are in that trial. A form that spans trials prints under the payer with its trial's lines and the whole-form footer, plus the note "This form also covers another trial. Its money is counted in the whole-show report." It goes into a separate "Covers more than one trial" total, not the trial net. In the show report's Trial Breakdown, the same forms make one extra row, so the rows still sum to the show total. Nothing is attributed that the ledger does not record.

## Do nothing, delete, or link: weighed

- **Do nothing.** The totals are already right on the practice show. But the cash and check split is wrong whenever a form is paid by a different method than its entries record. And a dog refunded at the desk after withdrawing is still left off the report (the 2708 known gap). A secretary counting the cash box at closeout hits both. Rejected.
- **Link to what exists.** No existing page gives whole-show money by method:
  - Entry Forms (`EnrollmentCard`) shows each form's paid and refunded amounts, but no totals and no split.
  - The Show Closeout card splits ledger cash and check, but only for payments received during the show, with no card money and no refunds by method.
  - Club Payments and the payout figures cover card money only.
  - `PayoutLedgerPage` is site-admin only.
  - A link would send the secretary to four places and leave the sums to her.
- **Delete the method breakdown** and point to the Closeout card. This loses money paid before the show, and the Closeout card would have to grow to replace it. That is new surface on another page.
- **Conclusion.** Fix the report. Share one form-money module with Trial financials instead of keeping a second rule (decision 4). Delete `hasOwnMoney` and the cascade special cases: they exist only because the report read entry statuses.

## Owner decisions needed

1. **Collected, Refunded and Net move from each line to a footer under each form.** Recommend yes. Desk money is not recorded per dog, so a per-line figure is a guess.
2. **Spanning forms on a trial report: option 2** (counted once, whole, in a separate total). Recommend option 2.
3. **The payer is the form's person, even when someone else paid a payment link for that form.** Recommend yes. The secretary reconciles forms.
4. **Trial financials (on screen, same page) reads the same form-money module**, so the two money views cannot disagree again. The alternative is to drop its money figures and link to the report's Trial Breakdown. Recommend the shared module.
5. **Money that needs a connection.** The ledger read is online (`listShowPayments`). Offline, the report prints the lines and fees, and in place of the money it says "Money totals need a connection. Reconnect and open the report again." It never prints $0. Recommend yes.

## PR sequence (each mergeable alone, no migration needed)

1. **Data only.** Carry the form id, `paid_amount`, `refund_amount`, `card_covered_cents` and the payer's name onto `ReportEntry`. The secretary read already fetches these in `loadSecretaryEnrollmentsMap`; `ReportDbEntry.registration` drops them today. Load `show_payments` for the report. Add the cents and dollars helper. No visible change.
2. **MYK9-2723.** Sections by payer and the CLASS column. Money math is unchanged, so the total stays $510.
3. **The pure module** `features/financial/formMoney.ts`: per-form desk money by method, card money, and show and trial rollups with the spanning-form total. Tests only, no UI.
4. **MYK9-2710.** The report reads the module for the summary, the method breakdown, the trial breakdown and the form footers. Delete `hasOwnMoney`, `isLineOnFinancialReport`'s cascade rule and the per-line money columns. Rewrite `financialReportParity.test.ts` to the new rule.
5. **Trial financials** on the shared module (decision 4).

## Testing phase

- **Unit fixtures (step 3, assertion first, run red).** Show net = Σ forms (desk net + card net), and no line or footer prints a refund the form did not give. Cases:
  - part refund
  - refund then repay
  - unpaid sibling
  - a form spanning Sunday and Monday, with the trial rows summing to the show
  - a form paid by cash whose entries say check
  - a refund with no method
  - a Stripe partial refund
  - a desk late entry whose ledger row names only the entry
  - a ledger that disagrees with the form columns, which prints "Not split by method"
- **Practice show `b46af698` (whole show), after each step 2, 4 and 5 deploys** (read-only walk, mock-show step 12.2):
  - Cash $240 and Check $150 (not $210 and $180). Online: $150 collected, $30 refunded, $120 net.
  - Summary: Collected $540, Refunded $30, Net $510.
  - Cara Evans's form MK9-000371 shows Cash $60.
  - Tucker sits under Gina Jones, not Hal Jones.
  - Both of Mabel's Sunday entries sit under Cara Evans, and Dan Fox has no section unless he paid.
  - Rosie sits under Dave Green, not Kim Green.
  - madeup's Monday Interior and Container lines read as two classes.
  - Trial financials agrees with the Trial Breakdown.
- **Suite.** The whole app suite shuffled once, and `pnpm typecheck`. Mutation checks on the new money tests must run red.
