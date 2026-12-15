-- MYK9-3045: a random-draw show takes no entry and no payable cart line until the draw has run.
--
-- Until now only the registration wizard honoured entry_method = 'random_draw'. A stale page, the /cart page
-- or a direct call could still take payment or admit a dog ahead of the draw. This puts the rule in the
-- database, where every path meets it:
--
--   * public.entries BEFORE INSERT: refused on a draw show until draw_runs has a row for it. The draw itself
--     (private.run_entry_draw_seeded) promotes winners into entries, so that function carries a function-level
--     setting, myk9.entry_draw_running, which the trigger accepts.
--   * public.entry_cart_items BEFORE INSERT: refused the same way, so no card can be taken for a draw show.
--   * private.guard_entry_method_change: also refuses a method change while a live cart exists for the show,
--     so a cart opened before the switch can never reach fulfilment on a draw show.
--
-- After the draw has run the show behaves as an ordinary show for whatever places are left.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.draw_show_admission_closed(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_show_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.entry_method = 'random_draw')
    AND NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id)
    AND pg_catalog.current_setting('myk9.entry_draw_running', true) IS DISTINCT FROM 'on';
$$;

REVOKE ALL ON FUNCTION private.draw_show_admission_closed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.draw_show_admission_closed(uuid) TO service_role;

CREATE OR REPLACE FUNCTION private.refuse_entry_before_draw()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
BEGIN
  v_show_id := NEW.show_id;
  IF v_show_id IS NULL AND NEW.class_id IS NOT NULL THEN
    SELECT t.show_id INTO v_show_id
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    WHERE c.id = NEW.class_id;
  END IF;

  IF private.draw_show_admission_closed(v_show_id) THEN
    RAISE EXCEPTION 'This show takes entries by random draw. Enter the draw instead; places are given out when the secretary runs it.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_entry_before_draw() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.refuse_entry_before_draw() TO service_role;

CREATE TRIGGER entries_refuse_before_draw
  BEFORE INSERT ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.refuse_entry_before_draw();

-- Restoring a soft-deleted entry admits the dog just like an insert does.
CREATE TRIGGER entries_refuse_restore_before_draw
  BEFORE UPDATE OF deleted_at ON public.entries
  FOR EACH ROW
  WHEN (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)
  EXECUTE FUNCTION private.refuse_entry_before_draw();

CREATE OR REPLACE FUNCTION private.refuse_cart_item_before_draw()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
BEGIN
  SELECT c.show_id INTO v_show_id FROM public.entry_carts c WHERE c.id = NEW.cart_id;

  IF private.draw_show_admission_closed(v_show_id) THEN
    RAISE EXCEPTION 'This show takes entries by random draw, so classes cannot be added to a payable cart. Enter the draw instead.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_cart_item_before_draw() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.refuse_cart_item_before_draw() TO service_role;

CREATE TRIGGER entry_cart_items_refuse_before_draw
  BEFORE INSERT ON public.entry_cart_items
  FOR EACH ROW EXECUTE FUNCTION private.refuse_cart_item_before_draw();

-- The draw promotes winners into entries before it records draw_runs, so it runs inside a wrapper that
-- raises myk9.entry_draw_running for its own transaction only (the function body stays exactly as shipped).
ALTER FUNCTION private.run_entry_draw_seeded(uuid, text) RENAME TO run_entry_draw_seeded_inner;

CREATE FUNCTION private.run_entry_draw_seeded(p_show_id uuid, p_seed text DEFAULT NULL)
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
  PERFORM pg_catalog.set_config('myk9.entry_draw_running', '', true);
  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION private.run_entry_draw_seeded(uuid, text) IS
  'MYK9-3045: the draw itself (wrapper). Raises myk9.entry_draw_running for the transaction so winners can be promoted into entries before draw_runs is written, then calls the draw.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) TO service_role;

-- What the wizard asks: is this show still taking entries by draw right now? 'random_draw' until the draw
-- has run, 'first_received' for every other show and for a draw show once its draw is done. Exhibitors cannot
-- read draw_runs, so the answer comes from here, the same rule the triggers use.
CREATE OR REPLACE FUNCTION public.show_entry_phase(p_show_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.entry_method = 'random_draw')
         AND NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id)
      THEN 'random_draw'
    ELSE 'first_received'
  END;
$$;

COMMENT ON FUNCTION public.show_entry_phase(uuid) IS
  'MYK9-3045: random_draw while a draw show has not run its draw, first_received otherwise.';

REVOKE ALL ON FUNCTION public.show_entry_phase(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.show_entry_phase(uuid) TO authenticated, service_role;

-- A live cart also locks the method (see the header).
CREATE OR REPLACE FUNCTION private.guard_entry_method_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.entry_method IS NOT DISTINCT FROM OLD.entry_method THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('entry_draw:' || NEW.id::text));

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.entry_draw_requests r WHERE r.show_id = NEW.id)
     OR EXISTS (
       SELECT 1 FROM public.entries e WHERE e.show_id = NEW.id AND e.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT 1
       FROM public.entries e
       JOIN public.classes c ON c.id = e.class_id
       JOIN public.trials t ON t.id = c.trial_id
       WHERE t.show_id = NEW.id AND e.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT 1
       FROM public.waitlist_entries w
       JOIN public.classes c ON c.id = w.class_id
       JOIN public.trials t ON t.id = c.trial_id
       WHERE t.show_id = NEW.id
     )
     OR EXISTS (
       SELECT 1 FROM public.entry_carts k WHERE k.show_id = NEW.id AND k.status IN ('active', 'fulfilling')
     ) THEN
    RAISE EXCEPTION 'The entry method cannot be changed once this show has entries, a wait list, an open cart or draw requests'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;
