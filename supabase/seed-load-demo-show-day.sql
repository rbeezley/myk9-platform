-- ============================================================================
-- MYK9-3026: put the canonical demo show on show day for a load rehearsal.
--
-- Applied by the load-rehearsal workflow ONLY, right after seed-load-fixture.sql.
-- It is deliberately not part of the fixture: the isolated e2e stack seeds the
-- fixture too, and its exhibitor tests need the demo show as seed-demo.sql dates it.
-- ============================================================================
BEGIN;

-- ---------------------------------------------------------------------------
-- 17d. DEMO SHOW ON SHOW DAY (MYK9-3026)
--
-- The canonical demo show (seed-demo.sql) is dated 45 days out, so an exhibitor
-- on one of its eight load rings meets the ringside show-day gate ("Ringside isn't
-- open for this show yet"). For the rehearsal only, move it to show day exactly as
-- the three load shows above: today in Chicago (the trials' zone) through today+2,
-- entries open through the first day. seed-demo.sql DELETEs and re-inserts this
-- show, so the restore step puts the canonical dates back. Ids, counts and entries
-- are untouched (the MYK9-109 profile stays comparable).
-- ---------------------------------------------------------------------------
UPDATE public.shows
SET start_date       = (((now() AT TIME ZONE 'America/Chicago')::date)::timestamp AT TIME ZONE 'UTC'),
    end_date         = ((((now() AT TIME ZONE 'America/Chicago')::date) + 2)::timestamp AT TIME ZONE 'UTC'),
    entry_open_date  = ((((now() AT TIME ZONE 'America/Chicago')::date) - 61)::timestamp AT TIME ZONE 'UTC'),
    entry_close_date = (((now() AT TIME ZONE 'America/Chicago')::date)::timestamp AT TIME ZONE 'UTC'),
    updated_at       = now()
WHERE id = 'dededede-0000-0000-0000-000000000010'::uuid;

-- Moving a published show's trial dates would queue automatic "show changed" emails to its
-- entrants about 5 minutes later (trg_queue_show_changed_email_trial). A rehearsal re-date is not
-- a real change, so the trigger is off for this one statement (inside this transaction, so a
-- failure restores it) and the check below proves nothing was queued.
ALTER TABLE public.trials DISABLE TRIGGER trg_queue_show_changed_email_trial;

UPDATE public.trials
SET date = (((now() AT TIME ZONE 'America/Chicago')::date) + CASE WHEN id = 'dededede-0000-0000-0000-000000000021'::uuid THEN 0 ELSE 1 END),
    updated_at = now()
WHERE show_id = 'dededede-0000-0000-0000-000000000010'::uuid
  AND id IN (
    'dededede-0000-0000-0000-000000000021'::uuid,
    'dededede-0000-0000-0000-000000000022'::uuid,
    'dededede-0000-0000-0000-000000000023'::uuid,
    'dededede-0000-0000-0000-000000000024'::uuid
  );

ALTER TABLE public.trials ENABLE TRIGGER trg_queue_show_changed_email_trial;

-- ---------------------------------------------------------------------------
-- 17e. NO EMAIL FROM THE REHEARSAL (MYK9-3377)
--
-- The fixture's accepted entries belong to load accounts with no mailbox, and Resend allows 100
-- emails a day. Mark every entry on the four load shows as already confirmed and reminded, so the
-- scheduled confirmation and reminder runs find nothing, and switch off the paper packet, so the
-- nightly packet and its print reminder skip these shows. seed-demo.sql DELETEs and re-inserts
-- these rows, so the restore step puts the defaults back.
-- ---------------------------------------------------------------------------
UPDATE public.entries
SET confirmation_email_status  = 'sent',
    confirmation_email_sent_at = now(),
    reminder_email_status      = 'sent',
    reminder_email_sent_at     = now()
WHERE show_id = 'dededede-0000-0000-0000-000000000010'::uuid
   OR (show_id >= 'a1090000-0000-0000-0010-000000000000'::uuid
       AND show_id < 'a1090000-0000-0000-0011-000000000000'::uuid);

UPDATE public.shows
SET uses_paper_packet = false,
    updated_at        = now()
WHERE id = 'dededede-0000-0000-0000-000000000010'::uuid
   OR (id >= 'a1090000-0000-0000-0010-000000000000'::uuid
       AND id < 'a1090000-0000-0000-0011-000000000000'::uuid);

DO $$
DECLARE
  v_moved integer;
  v_queued integer;
  v_unsent integer;
BEGIN
  SELECT count(*) INTO v_moved
  FROM public.trials t
  JOIN public.shows s ON s.id = t.show_id
  WHERE s.id = 'dededede-0000-0000-0000-000000000010'::uuid
    AND t.date BETWEEN (s.start_date AT TIME ZONE 'UTC')::date AND (s.end_date AT TIME ZONE 'UTC')::date
    AND t.date >= (((now() AT TIME ZONE 'America/Chicago')::date));
  IF v_moved <> 4 THEN
    RAISE EXCEPTION 'MYK9-3026 expected the demo show''s 4 trials on show day, found %', v_moved;
  END IF;
  SELECT count(*) INTO v_queued
  FROM public.show_lifecycle_email_jobs j
  WHERE j.show_id = 'dededede-0000-0000-0000-000000000010'::uuid
    AND j.step_type = 'show_changed'
    AND j.status = 'ready'
    AND j.due_at > now();
  IF v_queued <> 0 THEN
    RAISE EXCEPTION 'MYK9-3026 the date move queued % show-changed email job(s)', v_queued;
  END IF;
  SELECT count(*) INTO v_unsent
  FROM public.entries e
  JOIN public.shows sh ON sh.id = e.show_id
  WHERE (sh.id = 'dededede-0000-0000-0000-000000000010'::uuid
         OR (sh.id >= 'a1090000-0000-0000-0010-000000000000'::uuid
             AND sh.id < 'a1090000-0000-0000-0011-000000000000'::uuid))
    AND (sh.uses_paper_packet
         OR e.confirmation_email_sent_at IS NULL
         OR e.reminder_email_sent_at IS NULL);
  IF v_unsent <> 0 THEN
    RAISE EXCEPTION 'MYK9-3377 % load entries could still be emailed', v_unsent;
  END IF;
END $$;

COMMIT;
