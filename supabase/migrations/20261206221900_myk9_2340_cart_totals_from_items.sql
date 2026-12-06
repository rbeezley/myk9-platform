-- MYK9-2340, Part 1 of docs/plan-cart-server-first.md: the database owns a
-- cart's totals and its version.
--
-- Before this, the client wrote entry_carts.subtotal_cents / platform_fee_cents
-- / total_cents after every add and remove, from a copy of the cart it read
-- before its write. Two fast clicks each wrote the list they started from, so
-- the second write dropped the first line. Checkout never charged those
-- numbers (stripe-checkout re-prices the rows under its lease), but:
--   * the stored subtotal could disagree with the rows, and the owner could
--     write any total through PostgREST (RLS on entry_carts is FOR ALL);
--   * an item added or removed while no Stripe page was linked did not move
--     entry_carts.updated_at, the stamp hold_cart_spots / link_cart_checkout /
--     heal_cart_fees use to notice "the cart changed". Only the client's
--     totals write, landing just after, covered that gap.
--
-- After this:
--   1. private.derive_cart_totals(cart) sets subtotal_cents to the sum of the
--      cart's rows, blanks platform_fee_cents and total_cents (owner decision
--      D1, 2026-12-06: the fee is computed in one place, stripe-checkout, which
--      writes it when it links the Stripe page), clears a linked page (its
--      price no longer matches the rows), and so moves updated_at. Only for
--      active and expired carts: a paid or closing cart keeps what was charged.
--   2. Statement-level triggers on entry_cart_items call it once per cart the
--      statement touched: every insert and delete, and every update of a
--      column checkout prices or stamps on the entry.
--   3. A guard on entry_carts keeps the three totals from owner writes: a
--      direct write as authenticated (or anon) keeps the stored values (an
--      insert gets 0 / NULL / NULL) instead of failing, so a browser still
--      running the previous app keeps working during rollout.
--   4. Backfill: every active or expired cart with no linked page is derived
--      once. A cart with a linked page keeps the totals link_cart_checkout
--      wrote from its rows under the lease, so a page open right now still
--      matches what the webhook checks.
--
-- Locking (plan, Part 1.1): an item insert already holds KEY SHARE on its cart
-- through the foreign key. derive_cart_totals takes FOR NO KEY UPDATE, which
-- does not conflict with KEY SHARE, so two concurrent inserts queue on the cart
-- row instead of deadlocking (FOR UPDATE would deadlock them). The sum is read
-- in a SEPARATE statement after the lock, so in READ COMMITTED it sees the
-- other insert's committed line. One UPDATE ... SET subtotal = (SELECT sum)
-- would sum the pre-wait snapshot and lose a line.
-- The lock comes after the item write (item, then cart), while heal_cart_fees
-- locks the cart and then updates items. An owner edit of a line racing a fee
-- heal on the same active cart can therefore deadlock, and Postgres aborts one
-- side (the edit fails, or checkout answers an error and the exhibitor retries).
-- The sever triggers already had this edge for carts with a linked page. Paid
-- and closing carts are checked without a lock first, so the webhook's
-- fulfilment never meets it.
--
-- Who may write the totals: the guard lets a write through unless the current
-- role is authenticated or anon. SECURITY DEFINER functions run as their owner
-- (postgres), so derive_cart_totals, link_cart_checkout, heal_cart_fees and the
-- webhook's fulfilment RPCs (all service_role only) pass; so does service_role
-- through PostgREST, and a migration or psql session as postgres. The plan
-- named a transaction-local setting for derive_cart_totals; the role test
-- needs none, and a setting is one more thing a caller could try to forge.
--
-- DEPLOY ORDER: this migration, then stripe-checkout (Part 2), then the app
-- (Part 3). The deployed app's totals writes are kept-old and harmless; it
-- recomputes totals from the rows when it loads a cart.
--
-- Behavioral coverage (runs in CI only):
-- supabase/tests/myk9_2340_cart_totals_from_items_test.sql

BEGIN;

-- ============================================================================
-- 1. derive_cart_totals
-- ============================================================================
CREATE OR REPLACE FUNCTION private.derive_cart_totals(p_cart_id uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_subtotal bigint;
BEGIN
  IF p_cart_id IS NULL THEN
    RETURN;
  END IF;

  -- Peek first, unlocked: a paid or closing cart is never locked here, so an
  -- item write on it cannot queue against the webhook's cart-then-items order.
  SELECT c.status INTO v_status
  FROM public.entry_carts c
  WHERE c.id = p_cart_id;
  IF NOT FOUND OR v_status IS NULL OR v_status NOT IN ('active', 'expired') THEN
    RETURN;
  END IF;

  -- NO KEY UPDATE, not UPDATE: see the header (locking). Re-checked under the lock.
  SELECT c.status INTO v_status
  FROM public.entry_carts c
  WHERE c.id = p_cart_id
  FOR NO KEY UPDATE;
  -- A cart deleted in this statement (ON DELETE CASCADE) is not found.
  IF NOT FOUND OR v_status IS NULL OR v_status NOT IN ('active', 'expired') THEN
    RETURN;
  END IF;

  -- A separate statement: a fresh snapshot, taken after the lock wait.
  SELECT COALESCE(sum(i.entry_fee_cents), 0) INTO v_subtotal
  FROM public.entry_cart_items i
  WHERE i.cart_id = p_cart_id;

  -- Always an UPDATE, even when the sum is unchanged: a same-priced swap
  -- must still move updated_at (entry_carts_updated_at) for the lease RPCs.
  UPDATE public.entry_carts c
     SET subtotal_cents = v_subtotal::integer,
         platform_fee_cents = NULL,
         total_cents = NULL,
         stripe_checkout_session_id = NULL
   WHERE c.id = p_cart_id;
END;
$$;

COMMENT ON FUNCTION private.derive_cart_totals(uuid) IS
  'MYK9-2340: sets an active or expired cart''s subtotal to the sum of its rows, blanks the '
  'fee and total until checkout prices them, clears a linked page, and moves updated_at. '
  'Called by the entry_cart_items triggers only.';

REVOKE ALL ON FUNCTION private.derive_cart_totals(uuid) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. entry_cart_items triggers (statement level, one call per cart)
-- ============================================================================
-- Trigger functions are SECURITY DEFINER so they can call the private helper
-- whoever wrote the rows. Carts are derived in id order, so two statements
-- touching the same carts lock them in the same order.
CREATE OR REPLACE FUNCTION private.entry_cart_items_derive_cart_totals()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cart_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    FOR v_cart_id IN
      SELECT DISTINCT n.cart_id FROM new_rows n ORDER BY n.cart_id
    LOOP
      PERFORM private.derive_cart_totals(v_cart_id);
    END LOOP;
  ELSIF TG_OP = 'DELETE' THEN
    FOR v_cart_id IN
      SELECT DISTINCT o.cart_id FROM old_rows o ORDER BY o.cart_id
    LOOP
      PERFORM private.derive_cart_totals(v_cart_id);
    END LOOP;
  ELSE
    -- Every column checkout prices or stamps on the entry. Today's sever
    -- triggers watch the same fields but move nothing when no page is linked.
    FOR v_cart_id IN
      SELECT DISTINCT x.cart_id
      FROM old_rows o
      JOIN new_rows n ON n.id = o.id
      CROSS JOIN LATERAL (VALUES (o.cart_id), (n.cart_id)) AS x (cart_id)
      WHERE o.entry_fee_cents IS DISTINCT FROM n.entry_fee_cents
         OR o.dog_id IS DISTINCT FROM n.dog_id
         OR o.class_id IS DISTINCT FROM n.class_id
         OR o.cart_id IS DISTINCT FROM n.cart_id
         OR o.entry_id IS DISTINCT FROM n.entry_id
         OR o.handler_id IS DISTINCT FROM n.handler_id
         OR o.handler_name IS DISTINCT FROM n.handler_name
         OR o.jump_height IS DISTINCT FROM n.jump_height
         OR o.special_requests IS DISTINCT FROM n.special_requests
         OR o.junior_fee_declared IS DISTINCT FROM n.junior_fee_declared
      ORDER BY x.cart_id
    LOOP
      PERFORM private.derive_cart_totals(v_cart_id);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.entry_cart_items_derive_cart_totals() FROM PUBLIC, anon, authenticated;

-- Transition tables allow one event per trigger and no column list, so three
-- triggers, and the update trigger filters columns itself.
DROP TRIGGER IF EXISTS trg_entry_cart_items_derive_totals_ins ON public.entry_cart_items;
CREATE TRIGGER trg_entry_cart_items_derive_totals_ins
  AFTER INSERT ON public.entry_cart_items
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.entry_cart_items_derive_cart_totals();

DROP TRIGGER IF EXISTS trg_entry_cart_items_derive_totals_del ON public.entry_cart_items;
CREATE TRIGGER trg_entry_cart_items_derive_totals_del
  AFTER DELETE ON public.entry_cart_items
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.entry_cart_items_derive_cart_totals();

DROP TRIGGER IF EXISTS trg_entry_cart_items_derive_totals_upd ON public.entry_cart_items;
CREATE TRIGGER trg_entry_cart_items_derive_totals_upd
  AFTER UPDATE ON public.entry_cart_items
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.entry_cart_items_derive_cart_totals();

-- ============================================================================
-- 3. The owner cannot write the totals
-- ============================================================================
-- SECURITY INVOKER on purpose: current_user must be the writer's role, not
-- this function's owner. Keeps the old values rather than raising, so the
-- previous app's totals writes (which also sever the page) still succeed.
CREATE OR REPLACE FUNCTION private.entry_carts_protect_totals()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- A new cart has no rows yet.
    NEW.subtotal_cents := 0;
    NEW.platform_fee_cents := NULL;
    NEW.total_cents := NULL;
  ELSE
    NEW.subtotal_cents := OLD.subtotal_cents;
    NEW.platform_fee_cents := OLD.platform_fee_cents;
    NEW.total_cents := OLD.total_cents;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.entry_carts_protect_totals() FROM PUBLIC, anon, authenticated;
-- The trigger runs as the writer, who needs EXECUTE on the trigger function
-- only through the trigger itself; Postgres does not check EXECUTE for
-- trigger functions, so no grant is needed.

DROP TRIGGER IF EXISTS trg_entry_carts_protect_totals ON public.entry_carts;
CREATE TRIGGER trg_entry_carts_protect_totals
  BEFORE INSERT OR UPDATE ON public.entry_carts
  FOR EACH ROW
  EXECUTE FUNCTION private.entry_carts_protect_totals();

-- ============================================================================
-- 4. Backfill
-- ============================================================================
DO $$
DECLARE
  v_cart_id uuid;
BEGIN
  FOR v_cart_id IN
    SELECT c.id
    FROM public.entry_carts c
    WHERE c.status IN ('active', 'expired')
      AND c.stripe_checkout_session_id IS NULL
    ORDER BY c.id
  LOOP
    PERFORM private.derive_cart_totals(v_cart_id);
  END LOOP;
END;
$$;

COMMIT;
