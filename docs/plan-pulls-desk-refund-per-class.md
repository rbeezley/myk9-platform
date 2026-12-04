# Pulls: record a desk refund or "no refund" for one check or cash class

> **Status:** Active

Tracking: MYK9-2736 (follow-up from MYK9-2683, PR #4740). Money work: its own PR, never batched, independent review, and no code calls `refunds.create` or Stripe.

**Where this stands.** On 2026-12-03 the owner chose option 1 on MYK9-2736: fold this into the MYK9-2710 / MYK9-2725 form-ledger redesign after the mock shows. This plan is that per-class piece, written so it can be decided before anyone builds. It does not reopen that decision.

## The existing design, and why it is that way

- **Desk money lives on the entry form, not the class.** `show_payments` (MYK9-677) holds one signed row per cash or check payment, refund or reversal. A row's parent is a form or a formless entry, never both (`20260925181937_myk9_677_show_payments_ledger.sql:98-123`, `show_payments_one_parent`).
- **A desk refund is form-wide.** `private.record_enrollment_payment_core`, kind `refund` (`20261114013900_myk9_1961_refunded_fee_not_owed.sql:537-571`), caps the amount at the money held, writes one ledger row, adds to `enrollments.refund_amount`, and then calls the cascade (`:615`). The cascade (`:324-371`) stamps **every** desk-paid entry on the form `refunded`, unpaid siblings included. MYK9-773 and MYK9-1961 built it that way because the money has no per-class owner.
- **So the Pulls row has no action.** `PullReconciliationActions.tsx:36-46` shows "Paid at the desk, so there is no card refund to issue here". PR #4740 first linked to the entry form; Codex round 1 (P1) showed that refunding one class there refunds its siblings, so the link was removed. Round 2 hit the convergence stop, and the row was narrowed to one channel-free line.
- **"No refund" exists only for card payments.** `set_entry_refund_decision` refuses any entry that is not `online` and `paid` (`20261120223700_myk9_2249_refund_denied_email.sql:372-377`). That arm mirrors `refundToDecideRemoval` (`features/payments/pullReconciliation.ts:108-111`) on purpose (MYK9-2099, #4102). A denial also queues an email with the reason to the owner and handler (`:391-398`, MYK9-2249, #4234). `refund_decision` allows only `'denied'` (`20260722160000_add_pull_refund_decisions.sql:23`).
- **Listed, never counted.** `isPullsListEntry` lists a desk row through `isDeskPaidUnrefunded` (`features/waiting-for-you/refundsToDecide.ts:102-135`). The count (`findEntryRefundsToDecide`, `:78-82`) reads only paid-online rows. The row leaves the list only when the whole form is refunded.
- **The entry's own refund columns are Stripe's.** `entries.refund_amount` and `refunded_at` are written only by `stripe-refund-entry` (`20260609220000_entry_refund_columns.sql:37-41`) and feed the payout math. A desk refund must never use them.
- **The Financial Report cannot see a desk refund per dog today.** `hasOwnMoney` is false for a cascaded refund (`components/reports/financialReportTotals.ts:46-51, 277-300`). The parked MYK9-2710 design (`docs/plan-financial-report-ledger.md`) reads `show_payments` per form instead.

## The shape proposed (when it is built)

**One place for the money math:** `record_enrollment_payment_core`. Nothing new adds, caps or nets money anywhere else.

1. **Desk refund for one class.** A new RPC, `record_entry_desk_refund(entry, amount, method, received_on, note)`.
   - It authorizes with `private.can_record_show_payment` on the entry's show (the MYK9-2520 rule), checks the entry is removed, desk-paid and not refunded, then calls the core with a new argument, `p_for_entry_id`.
   - With `p_for_entry_id` set, the core caps the amount at the lower of the class fee and the money held. It writes the ledger row with the form as parent and a new nullable column, `show_payments.for_entry_id`, naming the class. It adds to `enrollments.refund_amount` as today. It marks **only that entry** `refunded`, with origin `enrollment`, so "Payment Due" undoes it like any form refund. Siblings are untouched.
   - Card-paid entries are refused (`private.entry_is_card_paid`). Explicit grants: `authenticated` and `service_role`, `anon` revoked.
2. **"No refund" for one class.** Widen the eligibility arm of `set_entry_refund_decision` to accept a removed, desk-paid, unrefunded entry. It saves `refund_decision = 'denied'` and the reason, and moves no money. The email follows owner decision 3.
3. **The read.** `isDeskPaidUnrefunded` also returns false once the entry itself is `refunded` or carries a decision. The count is untouched: `refundToDecideRemoval` stays paid-online only.

**What each screen shows.**

- **Pulls row (desk-paid):** two buttons, **Record refund** and **No refund**. Record refund opens the existing `EnrollmentRefundDialog` in a one-class mode: title "Record refund for this class", amount pre-filled with the class fee, method Cash or Check, optional note. No refund opens the same reason box as Deny refund ("Why is there no refund?").
- **After a decision:** the row shows "Refund recorded: $30.00 by check" or "No refund". A secretary removal or no-show leaves the list. A pull or withdrawal follows owner decision 4.
- **Entry form:** its payment history shows the refund row with the class name. The form's balance is right, because the money stays on the form.
- **Financial Report:** no change in this work. MYK9-2710's form read must sum `show_payments` as today and may use `for_entry_id` to name the class in a form footer. That is the record 2710 reads; no third place holds desk money.

**Order.** MYK9-2725 (allocation-aware cascade) first, since it rewrites the same cascade. Then this. Then MYK9-2710. Each is its own migration and PR, with an owner `db push`.

## Options weighed

| Option                                                        | What happens                                                                                 | Verdict                                                                                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Do nothing / keep deferred** (owner's choice of 2026-12-03) | The row stays listed with its note. The secretary refunds the whole form, or leaves the row. | Fine for the mock shows. Not fine for launch: the list never empties, and a club check refund for one dog is not on record.            |
| **Link to the entry form**                                    | One click to the form-wide refund.                                                           | Rejected. It refunds the siblings too (PR #4740 round 1).                                                                              |
| **Delete the desk listing**                                   | Revert #4740's listing; Pulls shows card rows only.                                          | Rejected. Rosie (MYK9-2683) would vanish again, with no reminder that a refund may be owed.                                            |
| **Fold into MYK9-2303** ("Refunded by the club")              | One "club paid it back" record for card and desk.                                            | Rejected. 2303 is card money after the payout, parked post-launch, with its own open design question. Desk money already has a ledger. |
| **"No refund" only, now**                                     | One small migration widens `set_entry_refund_decision`.                                      | Possible, but the owner already deferred both halves. It also leaves the refund half for later on the same row.                        |
| **Both, after 2725** (this plan)                              | One class refunded or declined, on the ledger 2710 reads.                                    | **Recommended**, in the order above, after the mock shows.                                                                             |

**Recommendation.** Keep the 2026-12-03 deferral through the mock shows. Then build the one-class refund and "No refund" together, after MYK9-2725 and before MYK9-2710, so the Financial Report reads one ledger with the class named on each refund.

## Testing phase

**SQL behavioral tests** (`supabase/tests/`, assertion first, each run red before the fix). Fixture: one form, two $30 check classes, $60 paid; class A withdrawn.

1. Refund class A $30 by check: A is `refunded`, B stays `paid`, the form is `partial_refund` with `refund_amount` 30, and the ledger has one -30 check row with `for_entry_id` = A.
2. A $31 refund on the $30 class is refused. A refund above the money still held is refused.
3. A second refund on class A is refused.
4. "Payment Due" after the class refund reopens A and nets the ledger to zero.
5. A card-paid class is refused. A caller without the record-payment right is refused (42501).
6. "No refund" on desk class A saves `denied` and the reason, and changes no money column; the email follows decision 3.
7. "No refund" on an unpaid desk class is refused. A card class still works as today.
8. Grants on the applied database (`pg_class.relacl`, `pg_attribute.attacl`): `anon` has nothing.

**Unit tests (vitest).**

- `isPullsListEntry`: a desk secretary removal leaves the list after a refund or "No refund"; a desk pull or withdrawal follows decision 4.
- `findEntryRefundsToDecide`: the count is the same before and after, for every desk case above.
- `PullReconciliationActions`: a desk row shows both buttons, and no Stripe function is called.

**Practice show `b46af698`.** Rosie (#104, check, In Season) gets a $30 class refund, and her other classes stay paid. Ollie (#108, pulled) gets "No refund". The refunds-to-decide count is unchanged. Full app suite run shuffled once, and `pnpm typecheck`.

## Owner decisions needed

1. Keep this on hold until after the mock shows, as you decided on Dec 3? (Recommend yes.)
2. When it is built, can a refund for one class be no more than that class's fee? (Recommend yes.)
3. When the secretary records "No refund" on a check or cash class, should the owner and handler get the same email with the reason that a card "Deny refund" sends? (Recommend yes.)
4. After a decision on a pull or withdrawal paid by check or cash: A) it stays on Pulls showing the decision, like card rows do today, or B) it leaves the list? (Recommend A, so check and card rows behave the same. A secretary removal or no-show leaves the list either way.)
5. If the secretary later clicks "Payment Due" on that form, should it also undo the one-class refund? (Recommend yes, the same as a form refund.)
