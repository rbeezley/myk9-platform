# Cart totals come from the server, not the click order

> **Status:** Active

Linear: MYK9-2340 (High, money). Design only. Replaces the client-side fix in PR #4363,
which closed unmerged after five Codex rounds (branch `claude/myk9-2340-cart-totals-3ewyp8`
kept for reference).

## The bug, in plain words

Clicking class chips quickly can drop an item from the cart on screen. `addItem`,
`removeItem` and `updateItem` in `apps/myk9show/src/store/cartStore.ts` read the cart
_before_ their database write and build the new item list and totals from that old copy
_after_ it. Two fast clicks each start from the same list, and the second one to finish
writes over the first. The same stale list is then written to `entry_carts` as
`subtotal_cents` / `platform_fee_cents` / `total_cents`.

What it does **not** do: charge the wrong amount. `stripe-checkout` re-reads the
`entry_cart_items` rows under its lease, re-prices every line from the fee rules, and
writes the totals itself (`link_cart_checkout`). A reload repairs the list on screen.

## Why the last fix did not converge

PR #4363 kept the client in charge and made it careful: a per-cart write queue, Pay
disabled while edits were pending, a Back-from-Stripe reset. Each round fixed one edge and
Codex found the next one further into checkout (round 5: reload before unlocking on Back,
guard cart replacement after an async clear, check the cart across tabs before pricing).
The client was being asked to make the cart consistent, and a browser tab cannot see the
other tab, the other device, or the write still in flight.

Owner decision (2026-11-24): server-first. Checkout prices from the `entry_cart_items` rows
at session creation, and a database trigger derives the `entry_carts` totals.

## What the code does today (checked on `main` at eda0e942)

| Fact                                                                                                                                                                  | Where                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Checkout already prices from the rows: re-reads the cart under a lease, re-prices each line, heals drift, and writes the totals when it links the Stripe page.        | `stripe-checkout/index.ts` (`checkoutUnderLease`)                      |
| The client writes all three totals after every add, remove and fee update, and on clear, recovery and reconcile.                                                      | `cartStore.ts`, `cartStore.recovery.ts`, `cartStore.reconciliation.ts` |
| The fee the client stores uses the **fallback** rate (7%), not the live `platform_settings` rate. The cart page computes the fee it shows from the live rate instead. | `cartStore.helpers.ts` `calculateCartTotals`                           |
| The owner can write any cart total directly through PostgREST (RLS is `FOR ALL`).                                                                                     | `sessionCartGuard.ts` header                                           |
| Item insert, delete and identity/handler/junior updates sever the Stripe page link, but only touch `entry_carts` when a page is linked.                               | `20260611210000`, `20260906140000`, `20261203194700`                   |
| So **an item added or removed while no page is linked does not move `entry_carts.updated_at`**, which is the stamp the lease RPCs use to notice "the cart changed".   | comment in `20261128031900_myk9_2455_heal_cart_fees.sql`               |
| Today that gap is covered only because the client's totals write happens to bump `updated_at` right after.                                                            | `cartStore.ts` `addItem` / `removeItem`                                |
| `updateItem` has no caller in the app.                                                                                                                                | `grep updateItem apps/myk9show/src`                                    |
| The webhook refuses a paid session the cart no longer links, and checks each paid line against Stripe's own line-item snapshot (MYK9-2036).                           | `sessionCartGuard.ts`, `cartPriceSnapshot.ts`                          |

## Design

Three parts. Each is its own PR, because money and migration work never batch.

### Part 1 (migration): the database owns the cart's totals and its version

One migration, `YYYYMMDDHHMMSS_myk9_2340_cart_totals_from_items.sql`.

1. **`private.derive_cart_totals(cart_id)`**, `SECURITY DEFINER`, `search_path = ''`.
   - Locks the cart row first with `SELECT … FOR NO KEY UPDATE`, then, in a **separate
     statement**, sums `entry_cart_items.entry_fee_cents`. `NO KEY UPDATE` is the lock an
     ordinary `UPDATE` of non-key columns takes; it does not conflict with the `KEY SHARE`
     lock each item insert already holds on the cart through its foreign key, so two inserts
     queue behind each other instead of deadlocking (`FOR UPDATE` would conflict with both
     `KEY SHARE` locks and abort one insert). The second insert's sum, read after the lock
     wait, sees the first one's committed line. (A single `UPDATE … SET subtotal = (SELECT
sum …)` would read the old snapshot after the lock wait and lose a line: the same race as
     today, moved into SQL.)
   - Writes `subtotal_cents := sum`, `platform_fee_cents := NULL`, `total_cents := NULL`
     (see decision D1), which also moves `updated_at` through the existing
     `entry_carts_updated_at` trigger.
   - Acts only on carts in `active` or `expired`. A cart that is `fulfilling`, `submitted`,
     `refund_pending` or `abandoned` is left alone, so the webhook's fulfilment writes to
     items never touch a paid cart's recorded totals.
2. **Statement-level `AFTER INSERT`, `AFTER DELETE` and `AFTER UPDATE` triggers** on
   `entry_cart_items`, with transition tables, that call the function once per distinct
   `cart_id` in the statement. A clear that deletes ten lines recomputes once. The update
   trigger runs when any column that checkout prices or stamps on the entry changed:
   `entry_fee_cents`, `dog_id`, `class_id`, `cart_id`, `entry_id`, `handler_id`,
   `handler_name`, `jump_height`, `special_requests`, `junior_fee_declared`. Today's sever
   triggers cover the same fields but move nothing when no page is linked, so these must
   move the version too.
   Every insert and delete moves `updated_at` even when the sum is unchanged, so a
   same-priced swap still reads as "the cart changed" to the lease RPCs.
3. **The owner can no longer write the totals.** A `BEFORE UPDATE` trigger on `entry_carts`
   keeps `OLD` values for the three total columns unless the write comes from
   `derive_cart_totals` (a transaction-local setting it sets) or from `service_role`
   (`link_cart_checkout`, `heal_cart_fees`, the payment-link path). It keeps the old value
   rather than raising, so a browser still running the old app keeps working during rollout.
4. **Backfill:** recompute every `active` / `expired` cart once, in the migration.
5. Explicit grants on the new function (`REVOKE ALL … FROM public, anon, authenticated`),
   checked against `pg_proc.proacl` on the applied database.

`link_cart_checkout` and `heal_cart_fees` keep writing the priced fee and total under the
lease. They already check `updated_at`, and that check now also catches a line added or
removed while no page was linked, which closes the gap in the table above.

### Part 2 (edge function): checkout prices what the exhibitor saw

`stripe-checkout` accepts an optional `expected_item_ids: string[]` in the cart request. Under
the lease, after the reload, it compares that set with the cart's row ids. If they differ it
answers 409 with the existing `CART_CHANGED_MESSAGE`, and the cart page reloads and shows the
rows that are really there. This one check answers three of the round-5 findings: a second
tab, a removal still in flight when Pay is pressed, and a stale list after Back from Stripe.
A request without the field (an older browser) skips the check and behaves as today.

No other checkout change: pricing already reads the rows.

### Part 3 (client): the store mirrors the server

1. `addItem` and `removeItem` write only `entry_cart_items`. They stop writing `entry_carts`
   (totals and the session sever, which the item triggers already do).
2. After the write, each one applies **only its own change** to the **current** store state
   with a functional `set`: add the new row if its id is not there, remove by id. Nothing is
   computed from a copy read before the await, so two fast clicks both land.
3. The store keeps a per-cart **revision**, bumped when each `addItem`, `removeItem` or
   `clearCart` starts, and a count of writes in flight. When the count returns to zero it notes the
   revision and re-reads the cart's items from the database once (the same select `loadCart`
   uses). The result replaces the list only if the revision is unchanged, no write is in
   flight, and the cart and account are the same (`captureCartWriteGuard`). Otherwise it is
   dropped, and the newer write's own settle re-reads. So a click made while the re-read is
   pending is never overwritten by it, and the screen still settles on the server's rows
   after a failure or another tab.
4. Totals on screen are computed from the list and the live fee rate, as the cart page
   already does. The store no longer keeps its own copy of the three numbers.
5. Pay is disabled while writes are in flight, and Pay sends the ids it shows as
   `expected_item_ids`.
6. `updateItem` is deleted (no caller). `clearCart`, the recovery and the reconcile paths
   stop writing totals. `clearCart` keeps its lifecycle write: a cart that links a Stripe
   page is still marked `abandoned`, so a late payment on that page is refunded.

Non-goals: no change to fee rules, the service fee, spot holds, the wizard's flow, the
Stripe page, or what the exhibitor sees in a cart that is not being edited quickly. No
per-cart write queue.

## Owner decision

**D1. What the cart row says the fee and total are before Pay.** Decided 2026-12-06
(Richard): **blank (NULL) until Pay**. The database knows the subtotal for certain; the service fee depends on
`platform_settings` and is computed in one place, the checkout function, which writes it
when it opens the Stripe page. Nothing shown to an exhibitor reads the stored fee today (the
cart page uses the live rate), and the stored fee is already wrong whenever the live rate is
not 7%.
Alternative: the trigger also computes the fee and total, which needs a third copy of the fee
formula in SQL plus an agreement test against `_shared/platformFee.ts`.

## Rollout

Deploy order: migration, then `stripe-checkout`, then the frontend. Each step works with
the previous version of the others: the old app's total writes are kept-old and harmless,
and the old app sends no `expected_item_ids`. `db push` and the function deploy need the
owner. No deploy on a show weekend.

## Testing phase

Done when every item passes. Behavioral SQL runs in the cloud container with the native
Supabase stack, and in CI.

**Part 1, SQL (`supabase/tests/myk9_2340_cart_totals_from_items_test.sql`)**

1. Insert, delete and fee update each set `subtotal_cents` to the sum of the rows and move
   `updated_at`.
2. Delete one line and insert a same-priced line: subtotal unchanged, `updated_at` moved.
   With no page linked, a change to `handler_id`, `handler_name`, `jump_height`,
   `special_requests`, `junior_fee_declared` or `entry_id` moves `updated_at`.
3. Two sessions insert into the same cart, with the lock order forced (two `psql`
   connections, steps in this order): A and B each `BEGIN` and take
   `SELECT 1 FROM entry_carts WHERE id = $cart FOR KEY SHARE`, the lock an item insert takes
   through its foreign key; then A inserts a line; then B inserts a line; then A commits, then
   B commits. **Both inserts succeed** and the subtotal counts both lines. With `FOR UPDATE`
   in the function, A's insert waits on B's `KEY SHARE`, B's then waits on A's, and Postgres
   raises a deadlock, so this test fails on the regression it guards.
4. As `authenticated` owner, `UPDATE entry_carts SET subtotal_cents = 1, total_cents = 1`:
   the values stay as derived and the statement succeeds.
5. As `service_role`, `link_cart_checkout` and `heal_cart_fees` still write the priced fee
   and total.
6. A `fulfilling` cart's totals do not change when the webhook links an item to its entry.
7. `hold_cart_spots` with the `updated_at` read before an item insert answers `cart_changed`.
8. Grants: `derive_cart_totals` is not executable by `anon` or `authenticated`
   (`pg_proc.proacl`).
9. The existing `myk9_2455_heal_cart_fees_test.sql`, `myk9_964_…` and `myk9_981_…` tests still
   pass.

**Part 2, edge function (vitest, Deno-free helper)**

10. Matching ids proceed; a missing, extra or swapped id answers 409 `CART_CHANGED_MESSAGE`
    and opens no Stripe page; an absent field skips the check.

**Part 3, client (vitest with the custom render)**

11. Assertion first: two `addItem` calls whose inserts resolve in reverse order leave both
    lines in the store.
12. `removeItem` twice while the first delete is held: neither line comes back.
13. Add then remove the same line while the insert is held: the line ends absent.
14. A failed insert followed by the settle re-read shows exactly the database rows.
15. The settle re-read is dropped after an account switch, and when a new `addItem` starts
    while the re-read is pending (hold the re-read, click, release it): the new line stays.
    The same with `clearCart` on a cart that links no page: the cleared lines stay gone.
16. Pay is disabled while a write is in flight, and the request carries the ids on screen.
17. No `entry_carts` write from `addItem`, `removeItem` or `clearCart` carries
    `subtotal_cents`, `platform_fee_cents` or `total_cents` (spy on the client). `clearCart`
    on a cart that links a page still writes `status: 'abandoned'`.

**End to end (Playwright, cloud)**

18. In the wizard, click four class chips as fast as the page allows, then open /cart: four
    lines, the right subtotal, and the Stripe page shows the same lines and total.
19. Two tabs on /cart: remove a line in tab B, press Pay in tab A: the "your entry changed"
    message, the list refreshes, and no Stripe page opens.
20. Shuffled app suite once (`pnpm vitest run --sequence.shuffle`); the store adds a
    module-scope counter, so also `pnpm vitest related cartStore.ts --run --sequence.shuffle`
    ten times.

**Reviews:** each PR gets the independent Codex review on the Mac; Part 1 also gets the
`migration-auditor` and `security-audit` diff review. Convergence rule as usual: a second
finding on the same path stops for a restructure, not a patch.

## Acceptance (replaces the issue's client-side criteria)

- Fast chip clicks never drop or resurrect a line on screen once writes settle.
- `entry_carts.subtotal_cents` always equals the sum of its rows for an active cart, and no
  owner write can change it.
- Every item change moves the cart's `updated_at`.
- Checkout refuses to open a page for a cart that differs from the one on screen.
- The client writes no cart totals.
