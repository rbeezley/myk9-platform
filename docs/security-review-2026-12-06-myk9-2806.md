# Security review: MYK9-2806 (desk refund for one check or cash class on Pulls)

**Mode:** Diff Review (branch: `claude/project-thread-hhr1xn`)
**Date:** 2026-12-06
**Categories run:** 1 (RLS), 3 (RBAC and privilege), 5 (data exposure), 6 (payment), 7 (input validation)

## Scope

Migration `20261206043700_myk9_2806_desk_refund_one_class.sql` (a new `show_payments.for_entry_id` column, `private.record_enrollment_payment_core` with `p_for_entry_id`, `private.enrollment_payment_answer` with the form's total, and the new `public.record_entry_desk_refund`), and the Pulls desk row that calls it.

## Findings

None.

## What was checked

- **Authorization before any write.** `record_entry_desk_refund` is `SECURITY DEFINER` with `search_path = ''`. It reads only the entry's show and form, then refuses (42501) any caller that `private.can_record_show_payment` (a site admin, or a secretary who manages the show's office) does not admit, before it locks or writes anything. It then refuses (42501) a class whose form belongs to another show, so money never moves on a show the caller was not authorized for. SQL tests 5e and 5f (and 5g: the other show's ledger is untouched).
- **Grants, on the applied local database.** `record_entry_desk_refund`: postgres, service_role, authenticated; not anon or PUBLIC (`pg_proc.proacl`, test 8a). `record_enrollment_payment_core` and `enrollment_payment_answer`: postgres only, as live (test 8b). `show_payments`: unchanged (postgres and service_role all, authenticated SELECT under its existing RLS, no anon), and no column-level ACLs (test 8c).
- **Whose money (Codex 4877 round 3).** A one-class refund is capped twice: by the form's net received (as every desk refund) and by the check and cash money the form's ledger holds. Money the form records with no ledger row (secretary_paid, group_payment, paid before the ledger) and card money cannot fund it (tests 9a to 9f, run red against a copy without the cap). The class itself must have been settled at the desk; group-paid, secretary-marked, waived, comped and card-paid classes are refused (9b, 9c, 5b).
- **Exactly one class, exactly its fee.** The amount must equal the class fee (tests 2a, 2b); the class must be removed, paid, unrefunded, undecided, and not a move-up (3, 5a, 5d, 5h, 6e). The form is locked, then the entry, and the class is checked under both locks, so a second concurrent refund waits and is refused by the same check as test 3.
- **No Stripe.** No edge function, no `refund_requests` row, no `refunds.create`. The refund is one `show_payments` row on the form and the form's `refund_amount`, as a form refund is today. The client calls only the `record_entry_desk_refund` RPC (unit test: no other RPC, no card dialog).
- **Existing guards still apply.** `restrict_payment_status_update` and the entries payment-field triggers run as before; a caller they refuse is refused. "Payment Due" reverses the refund like any form refund (tests 4a to 4d).
- **Data exposure.** The new answer keys (`total_amount`, `card_covered_cents`) go only to callers already authorized to record money on the form's show, who can read the form. `for_entry_id` is an entry id under the table's existing read rule.
- **Input.** Method is check or cash; the received date may not be after today on the show's calendar; the note is stored as text. The client shows fixed sentences per refusal hint; no SQL text reaches the screen.
