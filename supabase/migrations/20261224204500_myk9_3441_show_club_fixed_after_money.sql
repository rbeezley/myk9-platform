-- MYK9-3441: a show with recorded payments keeps its host club; a site admin
-- can still change it.
--
-- "Money recorded" is a paid entry, or anything private.count_show_money_blockers
-- (MYK9-3114) already counts against deleting a show. A show with no money
-- still moves. service_role and direct sessions are not gated, as in
-- enforce_show_publish_gate.

BEGIN;

CREATE OR REPLACE FUNCTION private.shows_refuse_club_move_after_money()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(current_setting('role', true), 'none') NOT IN ('authenticated', 'anon')
     OR (SELECT public.is_site_admin()) THEN
    RETURN NEW;
  END IF;

  -- Lock first, then check, as soft_delete_show does: the show row holds off
  -- new money rows that reference it, and locking the rows already there waits
  -- for one being marked paid.
  PERFORM 1 FROM public.shows WHERE id = OLD.id FOR UPDATE;
  PERFORM 1 FROM public.entry_carts WHERE show_id = OLD.id FOR UPDATE;
  PERFORM 1 FROM public.entry_payment_links WHERE show_id = OLD.id FOR UPDATE;
  PERFORM 1 FROM public.enrollments WHERE show_id = OLD.id FOR UPDATE;
  PERFORM 1 FROM public.stripe_orders so
   WHERE so.show_id = OLD.id
      OR so.enrollment_id IN (SELECT en.id FROM public.enrollments en WHERE en.show_id = OLD.id)
     FOR UPDATE;
  PERFORM 1 FROM public.refund_requests rr
   WHERE rr.show_id = OLD.id
      OR rr.cart_id IN (SELECT ec.id FROM public.entry_carts ec WHERE ec.show_id = OLD.id)
      OR rr.entry_payment_link_id IN (
        SELECT pl.id FROM public.entry_payment_links pl WHERE pl.show_id = OLD.id
      )
     FOR UPDATE;
  PERFORM 1 FROM public.entries e
   WHERE e.show_id = OLD.id
      OR e.class_id IN (
        SELECT c.id FROM public.classes c
          JOIN public.trials t ON t.id = c.trial_id
         WHERE t.show_id = OLD.id
      )
     FOR UPDATE;

  IF private.count_show_money_blockers(OLD.id) > 0
     OR EXISTS (
       SELECT 1 FROM public.entries e
        WHERE e.payment_status = 'paid'
          AND (
            e.show_id = OLD.id
            OR e.class_id IN (
              SELECT c.id FROM public.classes c
                JOIN public.trials t ON t.id = c.trial_id
               WHERE t.show_id = OLD.id
            )
          )
     )
  THEN
    RAISE EXCEPTION 'This show has payments recorded, so its host club can''t be changed. Contact myK9 support to move it.'
      USING ERRCODE = 'MK019';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION private.shows_refuse_club_move_after_money() IS
  'MYK9-3441: refuses (MK019) a change of shows.club_id by an API caller other than a site admin once the show has a paid entry or recorded money.';

REVOKE ALL ON FUNCTION private.shows_refuse_club_move_after_money()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_shows_refuse_club_move_after_money ON public.shows;
CREATE TRIGGER trg_shows_refuse_club_move_after_money
  BEFORE UPDATE OF club_id ON public.shows
  FOR EACH ROW
  WHEN (OLD.club_id IS DISTINCT FROM NEW.club_id)
  EXECUTE FUNCTION private.shows_refuse_club_move_after_money();

COMMIT;
