# Security review: MYK9-2340 Part 1 (cart totals from item rows)

**Mode:** Diff Review (branch: `claude/project-thread-qg0cxd`)
**Date:** 2026-12-06
**Categories run:** 1 (RLS), 3 (RBAC and privilege), 6 (payment)

## Scope

Migration `20261206221900_myk9_2340_cart_totals_from_items.sql`: `private.derive_cart_totals`, the three statement-level triggers on `entry_cart_items`, the `entry_carts` totals guard, and the backfill. No policy, grant on a table, edge function or client code changes.

## Findings

None that block. One accepted edge, recorded in the migration header: an owner edit of a line racing a `heal_cart_fees` call on the same active cart can deadlock, and Postgres aborts one side. No money moves on either outcome.

## What was checked

- **No new client surface.** All three functions are trigger-only. `pg_proc.proacl` on the applied local database is `{postgres=X/postgres}` for each: no EXECUTE for PUBLIC, anon or authenticated (SQL test T8). Postgres does not check EXECUTE or schema USAGE for trigger functions, so the triggers fire for every writer.
- **The owner can no longer write the totals.** As `authenticated`, an UPDATE of `subtotal_cents`, `platform_fee_cents` and `total_cents` succeeds and keeps the derived values; an INSERT of a cart gets 0 / NULL / NULL whatever it sent (T4). The guard is `SECURITY INVOKER`, so it sees the writer's role, and it keeps old values rather than raising so the deployed app keeps working.
- **Who passes the guard.** Every role except `authenticated` and `anon`. Every SECURITY DEFINER function that writes `entry_carts` was listed from `pg_proc` (`link_cart_checkout`, `heal_cart_fees`, `begin_cart_fulfillment`, `complete_cart_fulfillment`, `claim_abandoned_cart_refund`, `refund_requests_sync_closure`, `cart_item_identity_change_sever_session`, and the new `derive_cart_totals`). None is executable by authenticated or anon. The authenticated-callable definers that touch cart items (`reconcile_cart_closed_classes`, `force_delete_dog`, `soft_delete_dog`) only delete lines, which now re-derive the subtotal.
- **Payment.** Paid and closing carts (`fulfilling`, `submitted`, `refund_pending`, `abandoned`) are never derived, so the webhook's recorded totals stay as charged (T6). A line change on an active cart that links a Stripe page now severs the page, including an owner edit of `entry_fee_cents`, which no earlier sever trigger covered (T5). Before this, that edit left the stored subtotal as priced and the webhook's item-drift check caught it; with a derived subtotal the check would have compared the edited rows with themselves, so the page is severed instead and the webhook refuses it. `link_cart_checkout` and `heal_cart_fees` still write the priced fee and total (T5, `myk9_2455`).
- **Version stamp.** Every item insert, delete and priced-field update moves `entry_carts.updated_at`, so `hold_cart_spots` refuses a stamp read before a line was added (T7).
- **Concurrency.** Two sessions inserting into one cart in a forced lock order both succeed and both count (`scripts/qa/cart-totals-concurrency.sh`). Run red against `FOR UPDATE` (deadlock) and against a single-statement sum (lost line).
- **Item fees remain owner-writable** through the `entry_cart_items` policy, as before. `stripe-checkout` re-prices every line from the fee rules and never trusts the stored fee; Part 2 keeps that.
