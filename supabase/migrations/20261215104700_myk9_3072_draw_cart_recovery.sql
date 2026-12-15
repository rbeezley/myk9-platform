-- MYK9-3072 (item 1): an expired cart could still pay for a random-draw show before its draw.
--
-- private.guard_entry_method_change (20261215031700) refuses a method change while a cart is 'active' or
-- 'fulfilling', but an 'expired' cart does not block it. stripe-checkout's recovery (service_role) turns an
-- expired cart back to 'active' with its items, so a cart filled before the show switched to random draw
-- could reach Stripe; the entries trigger would then refuse the dog at fulfilment, after the card was charged.
-- (The app's own cartStore.recoverHold cannot reactivate: entry_carts_protect_status refuses it for
-- authenticated callers.)
--
-- New: entry_carts BEFORE UPDATE OF status refuses reactivating (any non-live status -> 'active' or
-- 'fulfilling') a cart that holds items for a draw show whose draw has not run. It takes the show's
-- entry_draw advisory lock first, the one the method-change guard and request_entry_draw take, so a recovery
-- and a method change serialize: whichever commits second sees the other. An empty cart may be reactivated:
-- entry_cart_items_refuse_before_draw still refuses every line added to it.
--
-- No new table, column or grant. Shared-system change: `supabase db push` needs the owner's typed approval
-- naming this migration. Behavioral test: supabase/tests/myk9_3072_draw_cart_recovery_test.sql.
-- Rollback: DROP TRIGGER entry_carts_refuse_reactivation_before_draw ON public.entry_carts;
-- DROP FUNCTION private.refuse_cart_reactivation_before_draw().

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.refuse_cart_reactivation_before_draw()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- The lock guard_entry_method_change and request_entry_draw take: a method change and a recovery never
  -- interleave. Whichever commits second sees the other (an active cart refuses the change; a draw show
  -- refuses the recovery). The check below runs after the lock, on a fresh snapshot.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || NEW.show_id::text));

  IF private.draw_show_admission_closed(NEW.show_id)
     AND EXISTS (SELECT 1 FROM public.entry_cart_items i WHERE i.cart_id = NEW.id) THEN
    RAISE EXCEPTION 'This show now takes entries by random draw, so this cart can no longer be paid for. Enter the draw instead.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_cart_reactivation_before_draw() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.refuse_cart_reactivation_before_draw() TO service_role;

CREATE TRIGGER entry_carts_refuse_reactivation_before_draw
  BEFORE UPDATE OF status ON public.entry_carts
  FOR EACH ROW
  WHEN (
    NEW.status IN ('active', 'fulfilling')
    AND OLD.status IS DISTINCT FROM NEW.status
    AND OLD.status NOT IN ('active', 'fulfilling')
  )
  EXECUTE FUNCTION private.refuse_cart_reactivation_before_draw();

COMMIT;
