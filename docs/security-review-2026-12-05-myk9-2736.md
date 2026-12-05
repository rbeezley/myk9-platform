# Security review: MYK9-2736 (one-class desk refund and desk "No refund")

**Mode:** Diff Review (branch: `claude/myk9-2736-desk-refund-one-class`)
**Date:** 2026-12-05
**Categories run:** 1 (RLS), 3 (RBAC and privilege), 5 (data exposure), 6 (payment, by analogy: desk money), 7 (input validation)

## Findings

None blocking after Codex round 1. Codex found one authorization gap, now fixed: the entry point authorized on the entry's show but moved money on its form, without checking that the form belongs to the same show. A class linked to another show's form could have refunded that show's money. The entry point now reads the form's show under the form lock and refuses a mismatch with 42501 (SQL tests 5f, 5g). It also refuses a move-up destination, whose money is on the entry it moved from (test 5h).

## What was checked

- **New column `show_payments.for_entry_id`.** No new table. The table already has RLS enabled and its select policy (MYK9-677); the column inherits the table grants (SELECT to authenticated, nothing to anon). The migration restates them, and the SQL test checks `has_column_privilege` on the applied database (authenticated yes, anon no). A CHECK limits the column to refund rows on a form.
- **`public.record_entry_desk_refund`.** `SECURITY DEFINER`, `search_path = ''`. It authorizes with `private.can_record_show_payment` on the entry's own show (the same predicate as `record_enrollment_payment`) before touching money, then locks the form and the entry and re-checks the class under the locks. `REVOKE ... FROM PUBLIC, anon`, `GRANT EXECUTE` to authenticated and service_role. Test 5e: a signed-in caller with no role gets 42501.
- **Amount.** The client sends the class fee, but the core refuses any amount other than the entry's own `entry_fee`, and the existing cap (money still held) still applies. A client cannot choose the amount.
- **`private.record_enrollment_payment_core`.** Still `SECURITY INVOKER`; the old signature is dropped and the new one is revoked from PUBLIC, anon and authenticated (test 8b, 8d). Callers without the new argument behave as before (the related money SQL tests pass).
- **`public.set_entry_refund_decision`.** Only its status arm changed (any payment method). The authorization block (site admin, show secretary, the show's club admin) and the row lock are unchanged; it moves no money.
- **No Stripe.** No `refunds.create`, no refund_requests row, no edge function. The client test asserts the card refund dialog is never opened from a desk row.
- **Errors.** The client maps refusals by hint to fixed sentences; no SQL text reaches the screen.
