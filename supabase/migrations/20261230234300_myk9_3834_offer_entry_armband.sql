-- MYK9-3834: a dog entered from a mailed wait-list offer had no armband on that entry, so the
-- judge's score confirmation said armband 0.
--
-- THE BUG. auto_assign_armband_on_accept returned early when pg_trigger_depth() > 1. A recorded
-- check confirms a mail-in offer's entry from inside another trigger
-- (private.entries_accept_paid_mail_in_offer, 20261223164700), so the armband was never written.
--
-- What changes
--   1. The function, copied from its latest definition (20261207053300), loses the depth guard.
--   2. Backfill: every live accepted entry with an empty armband takes the dog's show armband,
--      assigned first (next number) when the dog has none. No money column is written.
--
-- Grants unchanged.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.auto_assign_armband_on_accept()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_armband text;
  v_next_num integer;
  v_start_num integer;
  -- An entry that moves from one of these to 'confirmed' is accepted anew, so
  -- it is a new confirmation. Day-of and terminal moves (checked-in ..
  -- completed, withdrawn, scratched, absent, moved) are deliberately absent: a
  -- Pull then Put back, or Absent then Undo, must not trigger a second full
  -- confirmation mid-show.
  v_back_to_review constant text[] := ARRAY[
    'no-status', 'draft', 'submitted', 'waitlisted', 'paid', 'pending-payment',
    'not_accepted', 'move-up-requested', 'promotion-expired'
  ];
BEGIN
  -- Clear on RE-ACCEPTANCE, not on leaving: a declined entry (not_accepted)
  -- keeps its mark, so the date-based sender, which filters on the email fields
  -- and not on status, can never email it. Before the depth guard so it runs
  -- whatever the status change below decides.
  IF OLD.entry_status = ANY (v_back_to_review)
     AND NEW.entry_status = 'confirmed' THEN
    NEW.confirmation_email_sent_at := NULL;
    NEW.confirmation_email_status := 'pending';
  END IF;

  -- MYK9-3834: no trigger-depth guard. A mail-in wait-list offer is confirmed by
  -- another trigger (entries_accept_paid_mail_in_offer), and that entry needs
  -- its armband too. Nothing here can re-enter: this trigger fires only on
  -- UPDATE OF entry_status, and the sibling update below writes armband only.
  IF NEW.entry_status NOT IN ('accepted', 'confirmed') THEN
    RETURN NEW;
  END IF;
  IF OLD.entry_status IN ('accepted', 'confirmed') THEN
    RETURN NEW;
  END IF;

  IF NEW.dog_id IS NULL OR NEW.show_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(NEW.show_id::text));

  SELECT COALESCE(starting_armband_number, 100) INTO v_start_num
  FROM shows
  WHERE id = NEW.show_id
  FOR UPDATE;

  IF v_start_num IS NULL THEN
    v_start_num := 100;
  END IF;

  SELECT armband_number INTO v_armband
  FROM armbands
  WHERE show_id = NEW.show_id AND dog_id = NEW.dog_id;

  IF v_armband IS NULL THEN
    SELECT COALESCE(
      MAX(CASE WHEN armband_number ~ '^[0-9]+$' THEN armband_number::integer END),
      v_start_num - 1
    ) + 1 INTO v_next_num
    FROM armbands
    WHERE show_id = NEW.show_id;

    v_armband := v_next_num::text;

    INSERT INTO armbands (show_id, dog_id, armband_number, assigned_at, is_available)
    VALUES (NEW.show_id, NEW.dog_id, v_armband, NOW(), FALSE)
    ON CONFLICT (show_id, dog_id) DO UPDATE
      SET armband_number = EXCLUDED.armband_number,
          assigned_at    = EXCLUDED.assigned_at;
  END IF;

  UPDATE entries
  SET armband     = v_armband,
      updated_at  = NOW()
  WHERE show_id    = NEW.show_id
    AND dog_id     = NEW.dog_id
    AND id         <> NEW.id
    AND deleted_at IS NULL
    AND armband IS DISTINCT FROM v_armband;

  NEW.armband := v_armband;

  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.auto_assign_armband_on_accept() TO authenticated;

-- Backfill. One dog at a time, so two numberless dogs of a show get two numbers.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT e.show_id, e.dog_id
      FROM public.entries e
      JOIN public.shows s ON s.id = e.show_id AND s.deleted_at IS NULL
     WHERE e.deleted_at IS NULL
       AND e.dog_id IS NOT NULL
       AND NULLIF(btrim(e.armband), '') IS NULL
       AND e.entry_status IN ('accepted', 'confirmed', 'move-up-requested', 'checked-in', 'at-gate',
                              'in-ring', 'competing', 'completed')
     GROUP BY e.show_id, e.dog_id
     ORDER BY e.show_id, min(e.created_at), e.dog_id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext(r.show_id::text));

    INSERT INTO public.armbands (show_id, dog_id, armband_number, assigned_at, is_available)
    SELECT r.show_id, r.dog_id,
           (COALESCE(
              MAX(CASE WHEN a.armband_number ~ '^[0-9]+$' THEN a.armband_number::integer END),
              COALESCE((SELECT starting_armband_number FROM public.shows WHERE id = r.show_id), 100) - 1
            ) + 1)::text,
           now(), FALSE
      FROM public.armbands a
     WHERE a.show_id = r.show_id
    ON CONFLICT (show_id, dog_id) DO NOTHING;

    UPDATE public.entries e
       SET armband = a.armband_number,
           updated_at = now()
      FROM public.armbands a
     WHERE a.show_id = r.show_id AND a.dog_id = r.dog_id
       AND e.show_id = r.show_id AND e.dog_id = r.dog_id
       AND e.deleted_at IS NULL
       AND NULLIF(btrim(e.armband), '') IS NULL;
  END LOOP;
END;
$$;

COMMIT;
