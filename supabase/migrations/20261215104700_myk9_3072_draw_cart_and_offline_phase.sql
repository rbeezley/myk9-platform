-- MYK9-3072 (items 1 and 2): two ways a random-draw show could still be entered before its draw.
--
-- 1. Expired carts. private.guard_entry_method_change (20261215031700) refuses a method change while a cart
--    is 'active' or 'fulfilling', but an 'expired' cart does not block it. Both cart recovery paths
--    (cartStore.recoverHold in the app and stripe-checkout's own recovery) turn an expired cart back to
--    'active' with its items, so a cart filled before the show switched to random draw could reach Stripe.
--    The entries trigger would then refuse the dog at fulfilment, after the card was charged.
--    New: entry_carts BEFORE UPDATE OF status refuses reactivating ('expired' or any other non-live status
--    -> 'active' or 'fulfilling') a cart that holds items for a draw show whose draw has not run. Both
--    recovery paths meet it, and both already treat a failed recovery as "no cart". An empty cart may be
--    reactivated: entry_cart_items_refuse_before_draw still refuses every line added to it. It takes the
--    show's entry_draw advisory lock first, the one the method-change guard takes, so the two serialize.
--
-- 2. Offline desk. The desk asked the server for the show's phase (public.show_entry_phase) and kept the
--    answer in the device's own storage, so a second device that never asked, offline, recorded entries
--    and payments the server then refused at sync. The phase now travels with the replicated shows row:
--    shows.entry_method was already there; new shows.entry_draw_ran_at says the draw has run. Only the draw
--    writes it (private.run_entry_draw_seeded, under myk9.entry_draw_running); a trigger refuses every other
--    write. Setting it bumps shows.updated_at (update_shows_updated_at), which is what carries it to other
--    devices through incremental sync. Premium staleness uses the printed-facts fingerprint (MYK9-2645), so
--    this does not mark a premium out of date. draw_runs stays the source of truth for the admission
--    triggers; the column is the replicated copy of it, backfilled here.
--
-- Grants: shows has table-level grants and no column ACLs (MYK9-1019), so the new column reads like its
-- neighbours; writes are refused by private.guard_entry_draw_ran_at. No new table.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Behavioral test: supabase/tests/myk9_3072_draw_cart_and_offline_phase_test.sql.
-- Rollback: drop the two triggers and their functions, restore private.run_entry_draw_seeded from
-- 20261215031700, and drop shows.entry_draw_ran_at.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Expired carts.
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

-- 2. Offline desk: the draw-ran flag on the replicated shows row.
ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS entry_draw_ran_at timestamptz;

COMMENT ON COLUMN public.shows.entry_draw_ran_at IS
  'MYK9-3072: when this show''s random draw ran (a copy of draw_runs.run_at that replicates with the show, so an offline desk knows the phase). Written only by the draw. NULL = no draw has run.';

CREATE OR REPLACE FUNCTION private.guard_entry_draw_ran_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.current_setting('myk9.entry_draw_running', true) IS DISTINCT FROM 'on' THEN
    IF TG_OP = 'INSERT' AND NEW.entry_draw_ran_at IS NOT NULL THEN
      RAISE EXCEPTION 'Only the random draw can record that it has run' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.entry_draw_ran_at IS DISTINCT FROM OLD.entry_draw_ran_at THEN
      RAISE EXCEPTION 'Only the random draw can record that it has run' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_entry_draw_ran_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.guard_entry_draw_ran_at() TO service_role;

CREATE TRIGGER shows_guard_entry_draw_ran_at
  BEFORE INSERT OR UPDATE OF entry_draw_ran_at ON public.shows
  FOR EACH ROW EXECUTE FUNCTION private.guard_entry_draw_ran_at();

-- The draw wrapper from 20261215031700, now also stamping the show (same transaction, same setting).
CREATE OR REPLACE FUNCTION private.run_entry_draw_seeded(p_show_id uuid, p_seed text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM pg_catalog.set_config('myk9.entry_draw_running', 'on', true);
  v_result := private.run_entry_draw_seeded_inner(p_show_id, p_seed);
  UPDATE public.shows s
  SET entry_draw_ran_at = d.run_at
  FROM public.draw_runs d
  WHERE d.show_id = p_show_id AND s.id = p_show_id;
  PERFORM pg_catalog.set_config('myk9.entry_draw_running', '', true);
  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION private.run_entry_draw_seeded(uuid, text) IS
  'MYK9-3045/3072: the draw itself (wrapper). Raises myk9.entry_draw_running for the transaction so winners can be promoted into entries before draw_runs is written, calls the draw, then copies the run time to shows.entry_draw_ran_at.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded(uuid, text) TO service_role;

-- Backfill shows whose draw already ran.
SELECT pg_catalog.set_config('myk9.entry_draw_running', 'on', true);
UPDATE public.shows s
SET entry_draw_ran_at = d.run_at
FROM public.draw_runs d
WHERE d.show_id = s.id AND s.entry_draw_ran_at IS NULL;
SELECT pg_catalog.set_config('myk9.entry_draw_running', '', true);

COMMIT;
