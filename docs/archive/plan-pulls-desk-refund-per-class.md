# Pulls: record a desk refund or "no refund" for one check or cash class

> **Status:** Complete

Tracking: MYK9-2736 (follow-up from MYK9-2683, PR #4740). Money work: its own PR, never batched, independent review, and no code calls `refunds.create` or Stripe.

**Update, 2026-12-05.** The owner lifted the deferral, and after Codex round 3 on PR #4877 narrowed MYK9-2736 to **"No refund" only** (item 5 below, and the `isDeskPaidUnrefunded` read in item 6). The one-class desk refund (items 1 to 4, and the Record refund button) is refiled as its own issue, after MYK9-2710, and still follows this plan.

**Update, 2026-12-06.** MYK9-2806 builds items 1 to 4 and the Record refund button (migration `20261206052900`), after MYK9-2710 shipped. Codex round 3's points are answered: a one-class refund draws only on the check and cash money on the form's ledger, and the class must have been settled at the desk; the write answers with the form's `total_amount`; and the Financial Report (MYK9-2710) counts the refund row once, at the form.

**Where this stood.** On 2026-12-03 the owner chose option 1 on MYK9-2736: fold this into the MYK9-2710 / MYK9-2725 form-ledger redesign after the mock shows. This plan is that per-class piece, written so it can be decided before anyone builds. It does not reopen that decision.

## The existing design, and why it is that way

- **Desk money lives on the entry form, not the class.** `show_payments` (MYK9-677) holds one signed row per cash or check payment, refund or reversal. A row's parent is a form or a formless entry, never both (`20260925181937_myk9_677_show_payments_ledger.sql:98-123`, `show_payments_one_parent`).
- **A desk refund is form-wide.** `private.record_enrollment_payment_core`, kind `refund` (`20261114013900_myk9_1961_refunded_fee_not_owed.sql:537-571`), caps the amount at the money held, writes one ledger row, adds to `enrollments.refund_amount`, and then calls the cascade (`:615`). The cascade (`:324-371`) stamps **every** desk-paid entry on the form `refunded`, unpaid siblings included. MYK9-773 and MYK9-1961 built it that way because the money has no per-class owner.
- **So the Pulls row has no action.** `PullReconciliationActions.tsx:36-46` shows "Paid at the desk, so there is no card refund to issue here". PR #4740 first linked to the entry form; Codex round 1 (P1) showed that refunding one class there refunds its siblings, so the link was removed. Round 2 hit the convergence stop, and the row was narrowed to one channel-free line.
- **"No refund" exists only for card payments.** `set_entry_refund_decision` refuses any entry that is not `online` and `paid` (`20261120223700_myk9_2249_refund_denied_email.sql:372-377`). That arm mirrors `refundToDecideRemoval` (`features/payments/pullReconciliation.ts:108-111`) on purpose (MYK9-2099, #4102). A denial also queues an email with the reason to the owner and handler (`:391-398`, MYK9-2249, #4234). `refund_decision` allows only `'denied'` (`20260722160000_add_pull_refund_decisions.sql:23`).
- **Listed, never counted.** `isPullsListEntry` lists a desk row through `isDeskPaidUnrefunded` (`features/waiting-for-you/refundsToDecide.ts:102-135`). The count (`findEntryRefundsToDecide`, `:78-82`) reads only paid-online rows. The row leaves the list only when the whole form is refunded.
- **The entry's own refund columns are Stripe's.** `entries.refund_amount` and `refunded_at` are written only by `stripe-refund-entry` (`20260609220000_entry_refund_columns.sql:37-41`) and feed the payout math. A desk refund must never use them.
- **The Financial Report cannot see a desk refund per dog today.** `hasOwnMoney` is false for a cascaded refund (`components/reports/financialReportTotals.ts:46-51, 277-300`). The parked MYK9-2710 design (`docs/plan-financial-report-ledger.md`) reads `show_payments` per form instead.

## The shape proposed (when it is built)

**Where the money math lives:** the private SQL money core only. `record_enrollment_payment_core` adds, caps and nets; `private.enrollment_owed_cents` says what a form owes. Nothing in the app adds or nets desk money.

1. **Desk refund for one class.** A new RPC, `record_entry_desk_refund(entry, amount, method, received_on, note)`.
   - It authorizes with `private.can_record_show_payment` on the entry's show (the MYK9-2520 rule). It then locks the entry's form (`FOR UPDATE`) and the entry, and only then checks, under that lock, that the entry is removed, desk-paid, not refunded and not denied. Two secretaries refunding the same class at once: the second waits for the lock, sees the class refunded, and is refused. It cannot spend a sibling's money.
   - It calls the core with a new argument, `p_for_entry_id`. The core refunds exactly the class fee (refused if the form holds less), adds to `enrollments.refund_amount` as today, and marks **only that entry** `refunded`, with origin `enrollment`, so "Payment Due" undoes it like any form refund. Siblings are untouched.
   - Card-paid entries are refused (`private.entry_is_card_paid`).
   - **An entry with no form is refused.** Not synced yet: "This entry is not on an entry form yet. Try again once it has synced." An old entry already on the server with its own payment row: "This entry's payment is not on an entry form. Record its refund on the entry form after support moves it there." Since MYK9-1930 (`20261119173700_myk9_1930_late_entry_gets_form.sql:1-20`) the server gives every desk late entry a form when it syncs, so both are rare. The Pulls button is disabled, with the matching sentence.
   - Grants: `REVOKE EXECUTE ... FROM PUBLIC, anon`, then `GRANT EXECUTE` to `authenticated` and `service_role`.
2. **The record, matching the MYK9-2710 plan (PR #4819, decision 9).** The refund is one `show_payments` row whose parent is the **form**, never the entry (`show_payments_one_parent` holds). The Financial Report counts it once, at the form, and only labels the dog's line. One difference from 2710's wording: the class is named in a new nullable column, `show_payments.for_entry_id`, not only in the free-text note. A note cannot be read reliably by a program; the column can. The note stays as the secretary typed it. 2710 should read the label from `for_entry_id`.
3. **The label, and "Payment Due".** The dog's line shows "Refunded at the desk" only while the entry itself is `refunded` and at least one refund row names it in `for_entry_id`. The amount shown is the class fee, since a class refund is always the full fee (rule 4). The label reads the entry's state, not a sum of old ledger rows, so "Payment Due" (which reopens the entry) clears it. A same-day payment and refund that net to zero write no reversal row (`20261114013900:572-591`, `HAVING sum(sp.amount) <> 0`), so nothing may rely on a reversal row as a boundary.
4. **A class refund is the whole class fee, never part of it.** A part refund would leave money on the form for a class that owes nothing, and three helpers (`enrollment_owed_cents`, `enrollment_reopen_cents` and the label) would each need to know how much was kept. Codex round 2 showed that each of those fixes opens another edge. So the one-class path refunds exactly the fee, capped by the money held. A part refund (for example, keeping a $5 processing fee) stays on the form-wide "Partial Refund" the form already has (owner decision 3). No owed or reopen rule changes.
5. **"No refund" for one class.** Widen the eligibility arm of `set_entry_refund_decision` to accept a removed, desk-paid, unrefunded entry, still under its row lock. It saves `refund_decision = 'denied'` and the reason, and moves no money. The email follows owner decision 4.
6. **The read.**
   - **The sibling stays paid on screen.**$1 Keep the desk channel too: when the entry's own status is generic `paid` and its signup method was card, read the channel from the form's settlement (`paid_by_check` / `paid_by_cash`, kept on the form's payment ledger), not from the signup method. Extend the existing `cardSignupPaidAtDesk` test through a sibling refund and a removal.
   - `isDeskPaidUnrefunded` returns false once the entry itself is `refunded` or carries a decision.
   - **An unread decision is unknown, not undecided.** While saved decisions have not loaded, a desk row keeps the disabled "Waiting for saved refund decisions" state that card rows use (`PullReconciliationActions.tsx:50-64`). Both RPCs re-check the saved decision at write time, so a stale screen cannot record a refund over a denial, or a denial over a refund.
   - The count is untouched: `refundToDecideRemoval` stays paid-online only.

**What each screen shows.**

- **Pulls row (desk-paid):** two buttons, **Record refund** and **No refund**. Record refund opens the existing `EnrollmentRefundDialog` in a one-class mode: title "Record refund for this class", amount shown as the class fee and not editable, method Cash or Check, optional note. No refund opens the same reason box as Deny refund ("Why is there no refund?").
- **After a decision:** the row shows "Refund recorded: $30.00 by check" or "No refund". A secretary removal or no-show leaves the list. A pull or withdrawal follows owner decision 5.
- **Entry form:** its payment history shows the refund row with the class name. The form's balance is right, because the money stays on the form.
- **Financial Report:** reads the refund once at the form (MYK9-2710) and labels the dog's line by rule 3.

**Order.** MYK9-2725 (allocation-aware cascade) first, since it rewrites the same cascade. Then MYK9-2710, so the Financial Report already reads the form ledger. Then this. Until 2710 ships, today's report leaves a class-refunded dog off: its status is `refunded` with no entry-level amount (`financialReportTotals.ts:277-300`). So the refund buttons ship only after 2710. Each step is its own migration and PR, with an owner `db push`.

## Options weighed

| Option                                                        | What happens                                                                                 | Verdict                                                                                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Do nothing / keep deferred** (owner's choice of 2026-12-03) | The row stays listed with its note. The secretary refunds the whole form, or leaves the row. | Fine for the mock shows. Not fine for launch: the list never empties, and a club check refund for one dog is not on record.            |
| **Link to the entry form**                                    | One click to the form-wide refund.                                                           | Rejected. It refunds the siblings too (PR #4740 round 1).                                                                              |
| **Delete the desk listing**                                   | Revert #4740's listing; Pulls shows card rows only.                                          | Rejected. Rosie (MYK9-2683) would vanish again, with no reminder that a refund may be owed.                                            |
| **Fold into MYK9-2303** ("Refunded by the club")              | One "club paid it back" record for card and desk.                                            | Rejected. 2303 is card money after the payout, parked post-launch, with its own open design question. Desk money already has a ledger. |
| **"No refund" only, now**                                     | One small migration widens `set_entry_refund_decision`.                                      | Possible, but the owner already deferred both halves. It also leaves the refund half for later on the same row.                        |
| **Both, after 2725 and 2710** (this plan)                     | One class refunded or declined, on the ledger 2710 reads.                                    | **Recommended**, in the order above, after the mock shows.                                                                             |

**Recommendation.** Keep the 2026-12-03 deferral through the mock shows. Then build the one-class refund and "No refund" together, after MYK9-2725 and MYK9-2710, so the Financial Report already reads one ledger and only labels the dog.

## Testing phase

**SQL behavioral tests** (`supabase/tests/`, assertion first, each run red before the fix). Fixture: one form, two $30 check classes, $60 paid; class A withdrawn.

1. Refund class A $30 by check: A is `refunded`, B stays `paid`, the form is `partial_refund` with `refund_amount` 30, and the ledger has one -30 check row, form parent, `for_entry_id` = A.
2. A $31 refund on the $30 class is refused. A refund above the money still held is refused.
3. A second refund on class A is refused. **Two overlapping sessions** refunding A at once: one succeeds, the other is refused, and B's money is untouched.
4. "Payment Due" after the class refund reopens A, nets the ledger to zero, and A shows no label. Then: full refund, "Payment Due", repay, refund class A again: A shows one refund, B stays paid.
5. A one-class refund of less than the fee is refused. The form's "Partial Refund" still works as today.
6. A card-paid class is refused. An entry with no form is refused. A caller without the record-payment right is refused (42501). A denied class cannot be refunded, and a refunded class cannot be denied.
7. "No refund" on desk class A saves `denied` and the reason, and changes no money column; the email follows decision 4.
8. "No refund" on an unpaid desk class is refused. A card class still works as today.
9. Grants on the applied database: `pg_class.relacl` and `pg_attribute.attacl` for `show_payments.for_entry_id`, and `has_function_privilege` on the exact signatures of both RPCs: `anon` false, `authenticated` true.

**Unit tests (vitest).**

- `resolveEffectivePaymentStatus`: an entry's own `paid` under a `partial_refund` form reads paid (class-refund sibling, add-on, card entry).
- After A is refunded, B is removed: B is listed with both desk actions.
- `isPullsListEntry`: a desk secretary removal leaves the list after a refund or "No refund"; a desk pull or withdrawal follows decision 5.
- A desk row whose decisions have not loaded shows the disabled waiting state.
- `findEntryRefundsToDecide`: the count is the same before and after, for every desk case above.
- `PullReconciliationActions`: a desk row shows both buttons, and no Stripe function is called.

**Practice show `b46af698`.** Rosie (#104, check, In Season) gets a $30 class refund, and her other classes stay paid. Ollie (#108, pulled) gets "No refund". The refunds-to-decide count is unchanged. The Financial Report shows Rosie's refund once, at her form, with Collected and Refunded checked separately. Full app suite run shuffled once, and `pnpm typecheck`.

## Owner decisions needed

1. Keep this on hold until after the mock shows, as you decided on Dec 3, and build it only after the Financial Report fix (MYK9-2710)? (Recommend yes.)
2. When it is built, can a refund for one class be no more than that class's fee? (Recommend yes.)
3. A one-class refund is always the whole class fee. To keep part (for example a $5 processing fee), the secretary uses the form's "Partial Refund", as today. OK? (Recommend yes: it keeps the money rules simple.)
4. When the secretary records "No refund" on a check or cash class, should the owner and handler get the same email with the reason that a card "Deny refund" sends? (Recommend yes.)
5. After a decision on a pull or withdrawal paid by check or cash: A) it stays on Pulls showing the decision, like card rows do today, or B) it leaves the list? (Recommend A, so check and card rows behave the same. A secretary removal or no-show leaves the list either way.)
6. If the secretary later clicks "Payment Due" on that form, should it also undo the one-class refund? (Recommend yes, the same as a form refund.)
