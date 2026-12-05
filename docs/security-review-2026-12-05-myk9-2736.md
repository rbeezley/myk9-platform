# Security review: MYK9-2736 (desk "No refund" on Pulls)

**Mode:** Diff Review (branch: `claude/myk9-2736-desk-refund-one-class`)
**Date:** 2026-12-05
**Categories run:** 1 (RLS), 3 (RBAC and privilege), 5 (data exposure), 6 (payment), 7 (input validation)

## Scope

After Codex round 3 the owner narrowed this PR to "No refund" only (2026-12-05). The one-class desk refund (a money write, a new RPC and a new ledger column) is taken out and refiled; nothing in this PR moves money.

## Findings

None.

## What was checked

- **`public.set_entry_refund_decision`** (migration `20261205062700_myk9_2736_desk_no_refund.sql`). One change from its latest definition (`20261120223700`): the status arm, besides a card payment (`payment_method = 'online'`), now admits a removed, paid, unrefunded class settled at the desk: check or cash on the class, or no method on the class and an entry form settled by check or cash. A class paid by a group payment, marked paid by the secretary, or waived is still refused (Codex round 4), so no denial email goes out without a card, check or cash payment behind it. The function also reads the form's `payment_status` through a `LEFT JOIN`; the lock stays `FOR UPDATE OF e`. Everything else is unchanged: `SECURITY DEFINER`, `search_path = ''`, the authorization block (site admin, show secretary, the show's club admin) before any read of the row's state is acted on, the non-blank reason, the idempotent second call and the denial email. `REVOKE EXECUTE ... FROM PUBLIC, anon`, `GRANT EXECUTE` to authenticated and service_role, confirmed on the applied local database (`pg_proc.proacl`: postgres, service_role, authenticated).
- **No money moves.** The function writes only `refund_decision`, its reason, time and decider on the entry, and queues the held `refund_denied` email. SQL test 1c compares the form's totals, its classes' statuses and its ledger before and after: unchanged. No Stripe call, no `refund_requests` row, no edge function.
- **Refusals.** A class still entered, a refunded class, an unpaid class, a group-paid or secretary-marked class, and a class with no method whose form is not settled at the desk are refused (22023) and keep no decision; a signed-in caller with no role gets 42501 (SQL tests 3a to 3g, 5). The existing column trigger that keeps clients from writing `refund_decision` directly is unchanged.
- **Email content.** The reason is typed by the secretary and sent to the owner and handler, as for a card denial; the form's help text says not to include card details. No new recipients.
- **Errors.** The client shows fixed sentences; no SQL text reaches the screen.
