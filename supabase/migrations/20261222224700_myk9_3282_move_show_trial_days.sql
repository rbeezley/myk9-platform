-- =============================================================================
-- MYK9-3282: move every trial of a show to new days in one step.
--
-- A secretary picks the new first day. Every live trial moves by the same number of calendar
-- days, so gaps and order are kept; start times are clock text and do not change. Optionally
-- (off by default, owner decision 2026-12-22) the entry opening and closing days, and a
-- random-draw show's draw period end, move by the same number of days.
--
-- public.move_show_trial_days(show, new first day, shift entry window, apply, fingerprint)
--   apply = false  a preview: what would change, what stops it, what to warn about.
--   apply = true   the same checks, then the writes, in one transaction. Refused without
--                  writing when anything blocks, or when the fingerprint no longer matches
--                  what the preview showed.
--
-- The preview and the write read ONE rule set, so the screen cannot offer a move the server
-- refuses. Existing triggers do the rest: show dates follow the trials (MYK9-2131), one
-- show-changed email per exhibitor (MYK9-2124), the publish gate and day-of close rule on
-- shows.
--
-- SECURITY DEFINER (it reads private helpers and draw_runs), so it authorizes first with
-- can_manage_show. current_setting('role') stays 'authenticated', so role-aware triggers
-- still apply.
--
-- Rollback: DROP FUNCTION public.move_show_trial_days(uuid, date, boolean, boolean, text);
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.move_show_trial_days(
  p_show_id uuid,
  p_new_first_day date,
  p_shift_entry_window boolean DEFAULT false,
  p_apply boolean DEFAULT false,
  p_fingerprint text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show public.shows;
  v_shift boolean := coalesce(p_shift_entry_window, false);
  v_first date;
  v_delta integer;
  v_tz text;
  v_today date;
  v_open date;
  v_close date;
  v_draw date;
  v_stops timestamp;
  v_new_open date;
  v_new_close date;
  v_new_draw date;
  v_draw_ran boolean;
  v_trials jsonb;
  v_fingerprint text;
  v_started text;
  v_blockers jsonb := '[]'::jsonb;
  v_warnings jsonb := '[]'::jsonb;
  v_old_opens timestamptz;
  v_old_closes timestamptz;
  v_new_opens timestamptz;
  v_new_closes timestamptz;
  v_open_now boolean;
  v_open_after boolean;
  v_email_count integer := 0;
  v_applied boolean := false;
BEGIN
  IF p_show_id IS NULL OR p_new_first_day IS NULL THEN
    RAISE EXCEPTION 'show and new first day are required' USING errcode = '22023';
  END IF;

  -- Authorize before reading anything about the show.
  IF auth.uid() IS NULL OR NOT coalesce(public.can_manage_show(p_show_id), false) THEN
    RAISE EXCEPTION 'You cannot change this show''s trial days.' USING errcode = '42501';
  END IF;

  SELECT * INTO v_show FROM public.shows s
   WHERE s.id = p_show_id AND s.deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Show not found.' USING errcode = 'P0002';
  END IF;

  PERFORM 1 FROM public.trials t
    WHERE t.show_id = p_show_id AND t.deleted_at IS NULL
    ORDER BY t.id
      FOR UPDATE;

  SELECT min(t.date),
         coalesce(jsonb_agg(
           jsonb_build_object('id', t.id, 'name', t.name, 'trial_number', t.trial_number,
                              'date', t.date)
           ORDER BY t.date, t.trial_number, t.id), '[]'::jsonb)
    INTO v_first, v_trials
    FROM public.trials t
   WHERE t.show_id = p_show_id AND t.deleted_at IS NULL;

  IF v_first IS NULL THEN
    RAISE EXCEPTION 'This show has no trials to move.' USING errcode = '22023';
  END IF;

  v_delta := p_new_first_day - v_first;

  -- The show's zone, from the same resolution the entry and draw deadlines are enforced in.
  SELECT w.tz INTO v_tz FROM private.show_entry_window(p_show_id, NULL, NULL, NULL, NULL) w;
  v_today := (now() AT TIME ZONE v_tz)::date;

  -- The entry days are stored as midnight UTC of the day meant; read and write them in UTC
  -- so a daylight-saving change between the two days cannot move the day.
  v_open := (v_show.entry_open_date AT TIME ZONE 'UTC')::date;
  v_close := (v_show.entry_close_date AT TIME ZONE 'UTC')::date;
  v_draw := (v_show.draw_close_date AT TIME ZONE 'UTC')::date;
  v_new_open := CASE WHEN v_shift THEN v_open + v_delta ELSE v_open END;
  v_new_close := CASE WHEN v_shift THEN v_close + v_delta ELSE v_close END;
  v_new_draw := CASE WHEN v_shift THEN v_draw + v_delta ELSE v_draw END;

  -- When draw requests stop: ask the rule the server enforces, never a copy of it. It gives the
  -- instant after the last open minute; a shift moves every input alike, so the new day is this
  -- one plus the same days.
  IF v_show.entry_method = 'random_draw' THEN
    v_stops := (private.show_draw_closes_at(p_show_id) - interval '1 minute') AT TIME ZONE v_tz;
  END IF;

  v_draw_ran := EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id);

  -- What the preview showed: the trial days and the entry window.
  v_fingerprint := md5(concat_ws('|',
    v_trials::text,
    v_show.entry_open_date::text, v_show.entry_open_time::text,
    v_show.entry_close_date::text, v_show.entry_close_time::text,
    v_show.draw_close_date::text, v_show.draw_close_time::text,
    v_show.status, v_show.accepts_day_of_entries::text, v_show.entry_method,
    v_show.draw_held_on::text, v_show.early_discount_ends_on::text));

  -- ---- What stops the move -------------------------------------------------
  IF v_show.status IN ('completed', 'cancelled') THEN
    v_blockers := v_blockers || jsonb_build_object('code', 'show_closed', 'status', v_show.status);
  END IF;

  SELECT coalesce(nullif(btrim(t.name), ''), 'Trial ' || t.trial_number::text)
    INTO v_started
    FROM public.trials t
   WHERE t.show_id = p_show_id AND t.deleted_at IS NULL
     AND (t.status IN ('in_progress', 'completed')
          OR t.actual_start_time IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.classes c
                      WHERE c.trial_id = t.id AND c.deleted_at IS NULL
                        AND (c.status IN ('in_progress', 'completed')
                             OR c.actual_start_time IS NOT NULL))
          -- classes.status lags the ring: it reads 'upcoming' until the first score, so a dog
          -- in the ring or scored counts too (submit_show_entries' rule, MYK9-516).
          OR EXISTS (SELECT 1 FROM public.entries e
                       JOIN public.classes c ON c.id = e.class_id
                      WHERE c.trial_id = t.id AND c.deleted_at IS NULL AND e.deleted_at IS NULL
                        AND (e.is_in_ring IS TRUE OR e.is_scored IS TRUE)))
   ORDER BY t.date, t.id
   LIMIT 1;
  IF v_started IS NOT NULL THEN
    v_blockers := v_blockers || jsonb_build_object('code', 'trial_started', 'trial', v_started);
  END IF;

  IF v_delta = 0 THEN
    v_blockers := v_blockers || jsonb_build_object('code', 'same_day');
  ELSIF p_new_first_day < v_today THEN
    v_blockers := v_blockers || jsonb_build_object('code', 'in_past');
  END IF;

  IF v_shift AND v_draw_ran THEN
    v_blockers := v_blockers || jsonb_build_object('code', 'draw_ran');
  END IF;

  IF v_delta <> 0 AND v_close IS NOT NULL THEN
    IF v_show.accepts_day_of_entries AND v_new_close <> p_new_first_day THEN
      -- The shows trigger only sees an entry-date write, so the rule is checked here too.
      v_blockers := v_blockers || jsonb_build_object('code', 'day_of_close');
    ELSIF NOT v_shift AND v_close <= v_first AND v_close > p_new_first_day THEN
      v_blockers := v_blockers
        || jsonb_build_object('code', 'closes_after_start', 'close', v_close);
    END IF;
  END IF;

  -- ---- What to warn about ---------------------------------------------------
  IF v_shift AND v_delta <> 0 AND v_show.status IN ('published', 'upcoming', 'in_progress') THEN
    v_old_opens := (v_open + coalesce(v_show.entry_open_time, time '00:00')) AT TIME ZONE v_tz;
    v_old_closes := ((v_close + coalesce(v_show.entry_close_time, time '23:59')) AT TIME ZONE v_tz)
                    + interval '1 minute';
    v_new_opens := (v_new_open + coalesce(v_show.entry_open_time, time '00:00')) AT TIME ZONE v_tz;
    v_new_closes := ((v_new_close + coalesce(v_show.entry_close_time, time '23:59')) AT TIME ZONE v_tz)
                    + interval '1 minute';
    v_open_now := coalesce(now() >= v_old_opens, false) AND coalesce(now() < v_old_closes, false);
    v_open_after := coalesce(now() >= v_new_opens, false) AND coalesce(now() < v_new_closes, false);

    IF v_open_now AND NOT v_open_after THEN
      v_warnings := v_warnings || CASE
        WHEN v_new_opens > now()
          THEN jsonb_build_object('code', 'entries_close_until', 'day', v_new_open)
        ELSE jsonb_build_object('code', 'entries_end_now', 'day', v_new_close)
      END;
    ELSIF NOT v_open_now AND v_open_after AND coalesce(now() >= v_old_closes, false) THEN
      v_warnings := v_warnings || jsonb_build_object('code', 'entries_reopen', 'day', v_new_close);
    END IF;
  END IF;

  -- ---- Who gets the email (the MYK9-2124 producer's own conditions) ---------
  IF v_show.status IN ('published', 'upcoming', 'in_progress')
     AND EXISTS (SELECT 1 FROM public.show_lifecycle_email_steps s
                  WHERE s.show_id = p_show_id AND s.step_type = 'show_changed' AND s.is_enabled)
  THEN
    SELECT count(*) INTO v_email_count
      FROM public.people p
     WHERE nullif(btrim(coalesce(p.email, '')), '') IS NOT NULL
       AND p.deleted_at IS NULL
       AND p.id IN (SELECT ids.person_id
                      FROM public.show_live_entry_person_ids(p_show_id) AS ids(person_id));
  END IF;

  -- ---- Apply ----------------------------------------------------------------
  IF coalesce(p_apply, false) AND jsonb_array_length(v_blockers) = 0 THEN
    IF p_fingerprint IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION 'The show changed since the preview. Check the new dates and try again.'
        USING errcode = '40001', hint = 'stale_preview';
    END IF;

    -- Trials first: the day-of rule on shows reads the first trial day.
    UPDATE public.trials t
       SET date = t.date + v_delta
     WHERE t.show_id = p_show_id AND t.deleted_at IS NULL;

    IF v_shift THEN
      UPDATE public.shows s
         SET entry_open_date = v_new_open::timestamp AT TIME ZONE 'UTC',
             entry_close_date = v_new_close::timestamp AT TIME ZONE 'UTC',
             -- A show that does not draw shows no draw date in the preview, so it keeps its own.
             draw_close_date = CASE WHEN s.entry_method = 'random_draw'
                                    THEN v_new_draw::timestamp AT TIME ZONE 'UTC'
                                    ELSE s.draw_close_date END
       WHERE s.id = p_show_id;
    END IF;

    v_applied := true;
  END IF;

  RETURN jsonb_build_object(
    'applied', v_applied,
    'fingerprint', v_fingerprint,
    'delta_days', v_delta,
    'trials', v_trials,
    'entry_open', v_open,
    'entry_open_time', v_show.entry_open_time,
    'new_entry_open', v_new_open,
    'entry_close', v_close,
    'entry_close_time', v_show.entry_close_time,
    'new_entry_close', v_new_close,
    'draw_ran', v_draw_ran,
    'draw_close', v_stops::date,
    'draw_close_time', v_stops::time,
    'new_draw_close', v_stops::date + CASE WHEN v_shift THEN v_delta ELSE 0 END,
    'draw_held_on', v_show.draw_held_on,
    'early_discount_ends', v_show.early_discount_ends_on,
    'waitlist_close', (v_show.waitlist_close_date AT TIME ZONE 'UTC')::date,
    'withdrawal_cutoff', (v_show.withdrawal_cutoff_date AT TIME ZONE 'UTC')::date,
    'mail_in_release', v_show.mail_in_release_date,
    'premium_published', v_show.published_premium_at IS NOT NULL,
    'email_count', v_email_count,
    'blockers', v_blockers,
    'warnings', v_warnings
  );
END;
$$;

COMMENT ON FUNCTION public.move_show_trial_days(uuid, date, boolean, boolean, text) IS
  'MYK9-3282: preview (apply false) or apply moving every live trial of a show by the same number of days, optionally with the entry window. Secretaries of the show only (can_manage_show). Applying needs the preview''s fingerprint and writes nothing while a blocker stands.';

REVOKE ALL ON FUNCTION public.move_show_trial_days(uuid, date, boolean, boolean, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.move_show_trial_days(uuid, date, boolean, boolean, text)
  TO authenticated;

COMMIT;
