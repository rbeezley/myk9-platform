-- MYK9-2675 (phase 1 of docs/plan-entry-window-times.md, MYK9-2613): entries open and close at a
-- TIME, not at midnight. The migration only; no client or edge function reads the new columns yet,
-- so until a writer ships (plan PR 5) every show holds 00:00 / 23:59 and behaves exactly as before.
--
-- 1. shows.entry_open_time / entry_close_time (time NOT NULL, defaults 00:00 / 23:59). The backfill
--    IS the default: 00:00 on the open day and 23:59 plus one minute on the close day is the old
--    whole-day rule exactly. entry_open_date / entry_close_date are untouched (a day, midnight UTC,
--    read in UTC), so every reader that only shows or sorts by the day keeps working.
-- 2. private.show_entry_window(show id, open date, open time, close date, close time) returns the
--    opening and closing INSTANTS:
--      opens_at  = (open day  + open time)  AT TIME ZONE <show zone>
--      closes_at = (close day + close time) AT TIME ZONE <show zone> + 1 minute
--    so a displayed 5:00 PM close accepts through 17:00:59 and refuses from 17:01:00. Not yet open
--    is now() < opens_at; closed is now() >= closes_at. The zone is the first trial's, from the indexed public.timezone_names snapshot (MYK9-1460)
--    (the first trial's zone, validated, else America/New_York); the id resolves the zone and
--    nothing else, so a caller passes the PROPOSED row's date and time fields. DST is whatever
--    Postgres applies to timestamp AT TIME ZONE (PostgreSQL docs, Appendix B.1): a repeated
--    fall-back time takes the offset after the change (standard time), a nonexistent spring-forward
--    time the offset before it (also standard time). The client and Deno helpers must assert the
--    same instants (plan section 2; supabase/tests/entry_window_times_test.sql pins them).
-- 3. Readers moved onto it: submit_show_entries (exhibitor open and close only), the publish
--    blocker entry_dates_out_of_order and the publish gate (the trigger passes NEW, so BEFORE INSERT
--    and BEFORE UPDATE validate the row about to be saved; a time-only edit now re-fires the gate),
--    update_own_entry_jump_height and request_own_entry_class_change (closed means now() >= closes_at).
--    create_show_with_children accepts the two times from p_show.
--
-- NOT changed, deliberately: the day-of fee tier and entries.is_day_of_show in submit_show_entries.
-- Owner decision D1 (b), 2026-12-01: day-of keeps today's calendar-day rule exactly; the closing time
-- only stops exhibitor entries. Officials keep adding entries past the closing moment.
--
-- Grants. shows has table-level grants and no column ACLs (anon SELECT from 20260725160000;
-- 20261128043700 relies on the same), so the new columns read and write like their neighbours and
-- writes stay under the shows UPDATE policy. The public page's anon and authenticated reads need
-- nothing further. Verify against the applied database after the push (pg_class.relacl, and that
-- pg_attribute.attacl is still null for these columns).
-- Every function is copied from its LATEST definition and changes only the window logic; grants on
-- each are restated unchanged.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS entry_open_time time NOT NULL DEFAULT TIME '00:00',
  ADD COLUMN IF NOT EXISTS entry_close_time time NOT NULL DEFAULT TIME '23:59';

COMMENT ON COLUMN public.shows.entry_open_time IS
  'MYK9-2675: wall-clock time entries open on entry_open_date, in the show''s timezone (the first trial''s). Default 00:00 = the old whole-day rule. Resolved to an instant by private.show_entry_window, never compared as local wall time.';
COMMENT ON COLUMN public.shows.entry_close_time IS
  'MYK9-2675: wall-clock time entries close on entry_close_date, in the show''s timezone. A displayed 17:00 accepts through 17:00:59 (private.show_entry_window adds the minute). Default 23:59 = the old whole-day rule.';

-- No GRANT here on purpose: shows has table-level grants only (see the header), and a
-- column-level GRANT would turn it into a column-ACL table for the PostgREST count guard.

-- ---------------------------------------------------------------------------
-- 2. The one window function
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.show_entry_window(
  p_show_id uuid,
  p_open_date timestamptz,
  p_open_time time,
  p_close_date timestamptz,
  p_close_time time
)
RETURNS TABLE (opens_at timestamptz, closes_at timestamptz, tz text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- The zone is resolved ONCE, from the indexed public.timezone_names snapshot
  -- (MYK9-1460), never the pg_catalog zone view (a ~60 ms catalog scan): the
  -- first trial's zone if the snapshot knows it, else America/New_York, the same
  -- rule as private.show_time_zone and submit_show_entries. SECURITY DEFINER so the
  -- forced-RLS snapshot is readable whoever calls. The zone is returned as tz so a
  -- caller that needs it too does not look it up again.
  -- A NULL date gives a NULL instant (no window on that side), as the old guards
  -- did. A NULL time takes the whole-day default. The dates are midnight UTC of
  -- the intended day, read in UTC (20260925023700); the zone applies to the TIME.
  SELECT
    CASE WHEN p_open_date IS NULL THEN NULL::timestamptz
         ELSE ((p_open_date AT TIME ZONE 'UTC')::date + COALESCE(p_open_time, TIME '00:00'))
              AT TIME ZONE z.tz
    END,
    CASE WHEN p_close_date IS NULL THEN NULL::timestamptz
         ELSE ((((p_close_date AT TIME ZONE 'UTC')::date + COALESCE(p_close_time, TIME '23:59'))
                AT TIME ZONE z.tz) + INTERVAL '1 minute')
    END,
    z.tz
  FROM (
    SELECT COALESCE(
      (SELECT n.name
         FROM public.timezone_names n
        WHERE n.name = (SELECT t.timezone
                          FROM public.trials t
                         WHERE t.show_id = p_show_id
                         ORDER BY t.date NULLS LAST, t.id
                         LIMIT 1)),
      'America/New_York') AS tz
  ) z;
$$;

COMMENT ON FUNCTION private.show_entry_window(uuid, timestamptz, time, timestamptz, time) IS
  'MYK9-2675: the opening and closing instants of an entry window. Takes the PROPOSED row''s entry_open_date, entry_open_time, entry_close_date, entry_close_time plus the show id, which only resolves the timezone (the first trial''s zone from the public.timezone_names snapshot, else America/New_York). opens_at = (open day + time) in the zone; closes_at = (close day + time) in the zone + 1 minute, so a displayed 17:00 close accepts through 17:00:59. Open is not now() < opens_at; closed is now() >= closes_at. DST follows timestamp AT TIME ZONE: a repeated time takes the later (standard) offset, a nonexistent one the earlier (standard) offset. Called only by SECURITY DEFINER functions and the publish blocker list.';

REVOKE ALL ON FUNCTION private.show_entry_window(uuid, timestamptz, time, timestamptz, time) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.show_entry_window(uuid, timestamptz, time, timestamptz, time) FROM anon;
REVOKE ALL ON FUNCTION private.show_entry_window(uuid, timestamptz, time, timestamptz, time) FROM authenticated;

-- ---------------------------------------------------------------------------
-- 3. show_publish_blockers_for: the out-of-order line compares the moments.
--    Copied from its LATEST definition (20261119223100, MYK9-2197).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.show_publish_blockers_for(p_show public.shows)
RETURNS TABLE (key text, waiting_on text, eta text, "position" integer)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT b.key, b.waiting_on, b.eta, b."position"
    FROM private.club_publish_blockers_for(p_show.club_id) b
  UNION ALL
  -- Every show takes online entries (MYK9-2163); a legacy draft stored with
  -- them off is refused at publish (ONLINE_ENTRIES_REQUIRED_MESSAGE).
  SELECT 'online_entries_off'::text, 'secretary'::text, NULL::text, 25
   WHERE p_show.online_entries_enabled IS NOT TRUE
  UNION ALL
  -- Premium published = url and at both non-blank (premiumPublishState.ts);
  -- a stale premium still counts. A club that publishes its own is exempt.
  SELECT 'premium_not_published'::text, 'secretary'::text, NULL::text, 30
   WHERE NOT coalesce(p_show.publishes_own_premium, false)
     AND NOT (nullif(btrim(p_show.published_premium_url), '') IS NOT NULL
              AND p_show.published_premium_at IS NOT NULL)
  UNION ALL
  SELECT 'entry_dates_missing'::text, 'secretary'::text, NULL::text, 40
   WHERE p_show.entry_open_date IS NULL OR p_show.entry_close_date IS NULL
  UNION ALL
  -- MYK9-2675: the moments, not the days (docs/plan-entry-window-times.md
  -- section 2). A same-day window with the open before the close passes; a
  -- window that opens at or after the minute it closes is out of order. The
  -- row passed in supplies the dates, the times and the id (the id only picks
  -- the timezone), so a BEFORE trigger sees the PROPOSED window, not the stored
  -- one. With the default 00:00 / 23:59 this is the old rule exactly: equal
  -- days pass, an open day after the close day is refused.
  SELECT 'entry_dates_out_of_order'::text, 'secretary'::text, NULL::text, 50
   WHERE p_show.entry_open_date IS NOT NULL AND p_show.entry_close_date IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM private.show_entry_window(
                p_show.id, p_show.entry_open_date, p_show.entry_open_time,
                p_show.entry_close_date, p_show.entry_close_time) w
        WHERE w.opens_at >= w.closes_at
     );
$$;

COMMENT ON FUNCTION private.show_publish_blockers_for(public.shows) IS
  'MYK9-2197, window moments MYK9-2675: every blocker on publishing a show, evaluated on the row passed in (a trigger passes NEW, the RPC the stored row), ordered by position, which is the order the refusals fire in. Club lines come from private.club_publish_blockers_for; premium_not_published is exempt when shows.publishes_own_premium; entry_dates_out_of_order compares the opening and closing moments from private.show_entry_window (MYK9-2675). Called only by the publish triggers and public.show_publish_blockers (SECURITY DEFINER).';

REVOKE ALL ON FUNCTION private.show_publish_blockers_for(public.shows) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.show_publish_blockers_for(public.shows) FROM anon;
REVOKE ALL ON FUNCTION private.show_publish_blockers_for(public.shows) FROM authenticated;
-- ---------------------------------------------------------------------------
-- 4. enforce_show_publish_gate and its trigger. Function copied from its LATEST
--    definition (20261119223100, MYK9-2197); the one change is v_dates_changed.
--    The trigger's UPDATE OF list gains the two times.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_show_publish_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_turning_online_on boolean;
  v_dates_changed boolean;
  v_keys text[];
BEGIN
  -- API-roles-only carve-out (see 20260916003500's header). This gate is a
  -- backstop for PostgREST/API callers only, so it applies exclusively to the
  -- roles a PostgREST request actually runs as (`authenticated`, `anon`).
  -- Everything else -- a direct superuser session with no SET ROLE ('none'),
  -- and `service_role` (edge functions, crons, the seed script, and every
  -- supabase/tests/*.sql fixture) -- bypasses it. Not reachable from any
  -- client path: SECURITY DEFINER changes the effective user this function
  -- body runs as, not current_setting('role', true), which always reflects
  -- the caller's own SET ROLE (the JWT-derived `authenticated`/`anon` for a
  -- PostgREST request); a client cannot set this GUC itself.
  -- INVARIANT: service_role bypasses this gate; if publish ever moves behind
  -- an edge function (which runs as service_role), the gate must be
  -- restated there, not assumed inherited from this trigger.
  IF coalesce(current_setting('role', true), 'none') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- MYK9-2163: every show takes online entries, whatever its status. An API
  -- write may never create a row with them off or turn them off (directly or
  -- through set_show_online_entries). Turning them on, and a write that
  -- leaves an already-off legacy row off, pass here.
  IF (TG_OP = 'INSERT' AND NEW.online_entries_enabled IS NOT TRUE)
     OR (TG_OP = 'UPDATE' AND OLD.online_entries_enabled IS TRUE
         AND NEW.online_entries_enabled IS NOT TRUE) THEN
    -- Mirrors ONLINE_ENTRIES_ALWAYS_ON_MESSAGE (onlineEntryGate.ts) verbatim.
    RAISE EXCEPTION 'Every show takes online entries. This can''t be turned off.'
      USING ERRCODE = 'MK003';
  END IF;

  -- MYK9-979: the gated set is every PUBLICLY VISIBLE status
  -- (private.show_status_is_public), not only 'published'. A row that is not
  -- (or no longer) public is not gated past the check above: a draft may
  -- clear or reverse its window, turn online entries on, and be built in full
  -- before the club's payouts are enabled; moving a show back to draft always
  -- passes.
  IF NOT private.show_status_is_public(NEW.status) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND private.show_status_is_public(OLD.status) THEN
    -- An ALREADY-public show is never re-gated on its club, authorization,
    -- Stripe readiness or premium, and never retroactively, with these
    -- exceptions.

    -- MYK9-2163: a public show always takes online entries. Turning them off
    -- is refused above; this catches a legacy public row that is already off
    -- (written outside the API roles) on any other watched edit.
    IF NEW.online_entries_enabled IS NOT TRUE THEN
      -- Mirrors ONLINE_ENTRIES_REQUIRED_MESSAGE (onlineEntryGate.ts) verbatim.
      RAISE EXCEPTION 'A published show always takes online entries. Turn online entries on, or keep this show as a draft.'
        USING ERRCODE = 'MK003';
    END IF;

    -- MYK9-979: turning online entries ON for a public show needs the same
    -- payouts publishing does, so the switch cannot be flipped after
    -- publishing to get round the gate. Only a row written outside the API
    -- roles can be public with it off (MYK9-2163 set every row on).
    v_turning_online_on := NEW.online_entries_enabled IS TRUE
                           AND OLD.online_entries_enabled IS NOT TRUE;
    -- MYK9-2675: the opening and closing TIMES count as a change to the
    -- window too, so a time-only edit that closes before it opens is re-checked.
    v_dates_changed := NEW.entry_open_date IS DISTINCT FROM OLD.entry_open_date
                       OR NEW.entry_close_date IS DISTINCT FROM OLD.entry_close_date
                       OR NEW.entry_open_time IS DISTINCT FROM OLD.entry_open_time
                       OR NEW.entry_close_time IS DISTINCT FROM OLD.entry_close_time;
    -- MYK9-2197: the blocker list is only read when one of its answers is
    -- needed, never on an ordinary edit of an already-public row.
    IF v_turning_online_on OR v_dates_changed THEN
      SELECT coalesce(array_agg(b.key ORDER BY b."position"), ARRAY[]::text[])
        INTO v_keys
        FROM private.show_publish_blockers_for(NEW) b;
    END IF;
    IF v_turning_online_on THEN
      IF NEW.club_id IS NULL THEN
        -- Mirrors CLUB_REQUIRED_MESSAGE (onlineEntryGate.ts) verbatim.
        RAISE EXCEPTION 'Assign a club to this show before publishing. Entry fees are paid out to the club.'
          USING ERRCODE = 'MK003';
      END IF;
      IF 'payouts_not_enabled' = ANY (v_keys) THEN
        -- Mirrors ONLINE_ENTRIES_BLOCKED_MESSAGE (onlineEntryGate.ts) verbatim.
        RAISE EXCEPTION 'Connect your club''s payment account before turning on online entries. Online entry fees need somewhere to go. Find it under My Club → Payments.'
          USING ERRCODE = 'MK003';
      END IF;
    END IF;

    -- MYK9-716: only a CHANGE to its entry window is checked, so an edit that
    -- re-sends unchanged dates (even a legacy row that never had a window)
    -- still passes.
    IF NOT v_dates_changed THEN
      RETURN NEW;
    END IF;
    IF 'entry_dates_missing' = ANY (v_keys)
       OR 'entry_dates_out_of_order' = ANY (v_keys) THEN
      -- Mirrors ENTRY_WINDOW_PUBLISHED_MESSAGE (onlineEntryGate.ts) verbatim.
      RAISE EXCEPTION 'A published show has to keep its entry window: both dates set, and the close on or after the open. Discard this change or fix the dates.'
        USING ERRCODE = 'MK005';
    END IF;
    RETURN NEW;
  END IF;

  -- The row BECOMES publicly visible here: an INSERT of a public row, or an
  -- UPDATE from a non-public status into a public one. Every check runs.
  -- MYK9-2197: the blocker list for the row as it is about to be saved. The
  -- RPC public.show_publish_blockers reads the same function, so the list and
  -- these refusals cannot disagree.
  SELECT coalesce(array_agg(b.key ORDER BY b."position"), ARRAY[]::text[])
    INTO v_keys
    FROM private.show_publish_blockers_for(NEW) b;

  IF NEW.club_id IS NULL THEN
    -- Mirrors CLUB_REQUIRED_MESSAGE (onlineEntryGate.ts) verbatim.
    RAISE EXCEPTION 'Assign a club to this show before publishing. Entry fees are paid out to the club.'
      USING ERRCODE = 'MK003';
  END IF;

  -- MYK9-2163: the club's payouts are required whatever online_entries_enabled
  -- says (every public show takes online entries). Demo / test clubs are
  -- exempt inside the helper, until MYK9-11. A missing club_stripe_accounts
  -- row is refused by can_accept_online_entry_payment's own EXISTS check.
  IF 'payouts_not_enabled' = ANY (v_keys) THEN
    -- Mirrors PUBLISH_BLOCKED_MESSAGE (onlineEntryGate.ts) verbatim.
    RAISE EXCEPTION 'This club''s payouts aren''t enabled yet, so the show can''t be published. A club admin connects the bank account on the club''s Payments tab. If Stripe is reviewing the account, that usually takes a day or two.'
      USING ERRCODE = 'MK003';
  END IF;

  -- MYK9-2163: refused, never silently flipped (header section 4c). Only a
  -- legacy off row reaches this: an INSERT with it off was refused above.
  IF 'online_entries_off' = ANY (v_keys) THEN
    -- Mirrors ONLINE_ENTRIES_REQUIRED_MESSAGE (onlineEntryGate.ts) verbatim.
    RAISE EXCEPTION 'A published show always takes online entries. Turn online entries on, or keep this show as a draft.'
      USING ERRCODE = 'MK003';
  END IF;

  -- MYK9-2197: exhibitors need the premium to enter, so it is published
  -- before the show is, unless the club publishes its own premium list.
  IF 'premium_not_published' = ANY (v_keys) THEN
    -- Mirrors PREMIUM_NOT_PUBLISHED_MESSAGE (onlineEntryGate.ts) verbatim.
    RAISE EXCEPTION 'Publish the premium list before publishing the show, or turn on "We publish our own premium list" in the show''s settings. Exhibitors need the premium to enter.'
      USING ERRCODE = 'MK003';
  END IF;

  -- MYK9-716: a draft may have no entry window; publishing requires one.
  -- Checked last so the club and Stripe refusals above keep their precedence.
  -- Mirrors ENTRY_WINDOW_REQUIRED_MESSAGE / ENTRY_WINDOW_ORDER_MESSAGE
  -- (onlineEntryGate.ts) verbatim.
  IF 'entry_dates_missing' = ANY (v_keys) THEN
    RAISE EXCEPTION 'Set the entry window before publishing. Exhibitors need to know when entries open and close.'
      USING ERRCODE = 'MK005';
  END IF;

  IF 'entry_dates_out_of_order' = ANY (v_keys) THEN
    RAISE EXCEPTION 'The entry window can''t close before it opens. Fix the entry dates, then publish.'
      USING ERRCODE = 'MK005';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.enforce_show_publish_gate() IS
  'MYK9-579, extended by MYK9-716, MYK9-979, MYK9-2163, MYK9-2197 and MYK9-2675: server-side backstop for online entries (on ANY status, an INSERT with online_entries_enabled not true, or an UPDATE turning it from true to not true, is refused first, MK003, ONLINE_ENTRIES_ALWAYS_ON_MESSAGE) and for a show BECOMING PUBLICLY VISIBLE (private.show_status_is_public). Every payouts / premium / entry-date condition reads private.show_publish_blockers_for(NEW), the same function public.show_publish_blockers returns, so the list and the refusals cannot disagree. On an INSERT of a public row, or an UPDATE from a non-public status into a public one, refuses in order: a show with no club (MK003, CLUB_REQUIRED_MESSAGE); payouts_not_enabled (MK003, PUBLISH_BLOCKED_MESSAGE; demo clubs exempt); online_entries_off (online_entries_enabled not true; MK003, ONLINE_ENTRIES_REQUIRED_MESSAGE); premium_not_published (MK003, PREMIUM_NOT_PUBLISHED_MESSAGE; exempt when publishes_own_premium); entry_dates_missing / entry_dates_out_of_order (MK005, ENTRY_WINDOW_REQUIRED_MESSAGE / ENTRY_WINDOW_ORDER_MESSAGE). On an ALREADY-public show it refuses online_entries_enabled not true (MK003, ONLINE_ENTRIES_REQUIRED_MESSAGE), re-checks the club and payouts only when online_entries_enabled turns false -> true (MK003, CLUB_REQUIRED_MESSAGE / ONLINE_ENTRIES_BLOCKED_MESSAGE), and re-checks the entry window only when a date or an opening or closing time changes (MK005, ENTRY_WINDOW_PUBLISHED_MESSAGE); never retroactive, never on the premium. A row that is not public is gated only by the online-entries check above. Fires on BEFORE INSERT OR UPDATE OF status, entry_open_date, entry_open_time, entry_close_date, entry_close_time, online_entries_enabled (trg_enforce_show_publish_gate). Carves out coalesce(current_setting(''role'', true), ''none'') NOT IN (''authenticated'', ''anon''): a direct superuser session and service_role both bypass. INVARIANT: if publish ever moves behind an edge function (service_role), the gate must be restated there. MYK9-572''s club-approval refusal (MK004) is a separate trigger, trg_enforce_show_club_authorization, reading the same list (key club_not_approved), which fires first.';

REVOKE ALL ON FUNCTION public.enforce_show_publish_gate() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_show_publish_gate() FROM anon;
REVOKE ALL ON FUNCTION public.enforce_show_publish_gate() FROM authenticated;

DROP TRIGGER IF EXISTS trg_enforce_show_publish_gate ON public.shows;
CREATE TRIGGER trg_enforce_show_publish_gate
  BEFORE INSERT OR UPDATE OF status, entry_open_date, entry_open_time, entry_close_date, entry_close_time, online_entries_enabled ON public.shows
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_show_publish_gate();

-- ---------------------------------------------------------------------------
-- 5. create_show_with_children, copied from its LATEST definition (20261119223100,
--    MYK9-2197); the INSERT now takes the two times.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_show_with_children(p_show jsonb, p_trials jsonb, p_classes jsonb, p_judge_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller_auth        uuid;
  v_club_id            uuid;
  v_show_id            uuid;
  v_trial              jsonb;
  v_class              jsonb;
  v_inserted_trial_ids uuid[] := ARRAY[]::uuid[];
  v_class_trial_id     uuid;
  v_class_judge_id     uuid;
  v_inserted_class_id  uuid;
  v_inserted_show_id   uuid;
  v_trial_id           uuid;
  v_inserted_trial_id  uuid;
  v_class_id           uuid;
  v_owner_club_id      uuid;
  v_owner_show_id      uuid;
  v_owner_trial_id     uuid;
  v_trial_timezone     text;
BEGIN
  v_caller_auth := auth.uid();
  IF v_caller_auth IS NULL THEN
    RAISE EXCEPTION 'authentication required'
      USING ERRCODE = '42501';
  END IF;

  v_club_id := (p_show->>'club_id')::uuid;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'p_show must include a non-null club_id'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    public.is_site_admin()
    OR public.is_club_admin(v_club_id)
    OR public.is_trial_secretary(v_club_id)
  ) THEN
    RAISE EXCEPTION 'not authorized to create shows for club %', v_club_id
      USING ERRCODE = '42501';
  END IF;

  v_show_id := (p_show->>'id')::uuid;
  IF v_show_id IS NULL THEN
    RAISE EXCEPTION 'p_show must include a non-null id'
      USING ERRCODE = '22023';
  END IF;

  IF p_judge_ids IS NOT NULL AND array_length(p_judge_ids, 1) > 0 THEN
    IF EXISTS (
      SELECT 1
      FROM unnest(p_judge_ids) AS j(judge_uuid)
      WHERE NOT EXISTS (SELECT 1 FROM public.people WHERE id = j.judge_uuid)
    ) THEN
      RAISE EXCEPTION 'one or more p_judge_ids do not exist in public.people'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.shows (
    id, name, organization, start_date, end_date, location, status,
    club_id, entry_open_date, entry_close_date, entry_open_time, entry_close_time, pre_entry_fee,
    day_of_show_fee, accept_check_payments, accept_cash_payments,
    style, latitude, longitude, junior_handler_fee, online_entries_enabled, publishes_own_premium, updated_at
  ) VALUES (
    v_show_id,
    p_show->>'name',
    p_show->>'organization',
    (p_show->>'start_date')::date,
    (p_show->>'end_date')::date,
    NULLIF(p_show->>'location', ''),
    COALESCE(NULLIF(p_show->>'status', ''), 'draft'),
    v_club_id,
    NULLIF(p_show->>'entry_open_date', '')::date,
    NULLIF(p_show->>'entry_close_date', '')::date,
    -- MYK9-2675: the wall-clock times, as typed (HH:MM). Absent or blank takes
    -- the whole-day defaults, which is what every client sent before this.
    COALESCE(NULLIF(p_show->>'entry_open_time', '')::time, TIME '00:00'),
    COALESCE(NULLIF(p_show->>'entry_close_time', '')::time, TIME '23:59'),
    NULLIF(p_show->>'pre_entry_fee', '')::numeric,
    NULLIF(p_show->>'day_of_show_fee', '')::numeric,
    (p_show->>'accept_check_payments')::boolean,
    (p_show->>'accept_cash_payments')::boolean,
    COALESCE(NULLIF(p_show->>'style', ''), 'monogram'),
    NULLIF(p_show->>'latitude', '')::double precision,
    NULLIF(p_show->>'longitude', '')::double precision,
    NULLIF(p_show->>'junior_handler_fee', '')::numeric,
    true,  -- MYK9-2163: always on; p_show.online_entries_enabled is ignored.
    -- MYK9-2197: the club's own-premium exemption from the premium blocker; absent means false.
    COALESCE((p_show->>'publishes_own_premium')::boolean, false),
    NOW()
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id INTO v_inserted_show_id;

  -- A NULL return means the id already existed. The authorization above proved
  -- the caller may create shows for v_club_id — it proved nothing about a show
  -- that some other club already owns, so re-check the stored owner.
  -- FOR UPDATE: hold the row so the owner cannot change before the children land.
  IF v_inserted_show_id IS NULL THEN
    SELECT club_id INTO v_owner_club_id
    FROM public.shows
    WHERE id = v_show_id
    FOR UPDATE;

    IF v_owner_club_id IS DISTINCT FROM v_club_id THEN
      RAISE EXCEPTION 'show % belongs to another club', v_show_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  FOR v_trial IN SELECT value FROM jsonb_array_elements(COALESCE(p_trials, '[]'::jsonb))
  LOOP
    v_trial_id := (v_trial->>'id')::uuid;

    -- Only a value pg_catalog recognises as a real IANA zone ever reaches the
    -- column; anything else (missing key, empty string, typo) falls through
    -- to the column's own 'America/New_York' DEFAULT, exactly like
    -- getTrialTimezone() falls back client-side for the same bad input.
    SELECT n.name INTO v_trial_timezone
    FROM public.timezone_names n
    WHERE n.name = NULLIF(v_trial->>'timezone', '');

    INSERT INTO public.trials (
      id, show_id, name, date, trial_number, status, trial_type,
      planned_start_time, event_number, display_order, category, registry_id,
      timezone, updated_at
    ) VALUES (
      v_trial_id,
      v_show_id,
      v_trial->>'name',
      (v_trial->>'date')::date,
      NULLIF(v_trial->>'trial_number', ''),
      COALESCE(NULLIF(v_trial->>'status', ''), 'upcoming'),
      NULLIF(v_trial->>'trial_type', ''),
      NULLIF(v_trial->>'planned_start_time', ''),
      NULLIF(v_trial->>'event_number', ''),
      NULLIF(v_trial->>'display_order', '')::int,
      NULLIF(v_trial->>'category', ''),
      COALESCE(NULLIF(v_trial->>'registry_id', ''), 'AKC'),
      COALESCE(v_trial_timezone, 'America/New_York'),
      NOW()
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id INTO v_inserted_trial_id;

    -- Same guard, one level down: a conflicting trial id that hangs off a
    -- different show would otherwise become a legal parent for p_classes.
    IF v_inserted_trial_id IS NULL THEN
      SELECT show_id INTO v_owner_show_id
      FROM public.trials
      WHERE id = v_trial_id
      FOR UPDATE;

      IF v_owner_show_id IS DISTINCT FROM v_show_id THEN
        RAISE EXCEPTION 'trial % belongs to another show', v_trial_id
          USING ERRCODE = '42501';
      END IF;
    END IF;

    v_inserted_trial_ids := array_append(v_inserted_trial_ids, v_trial_id);
  END LOOP;

  FOR v_class IN SELECT value FROM jsonb_array_elements(COALESCE(p_classes, '[]'::jsonb))
  LOOP
    v_class_trial_id := (v_class->>'trial_id')::uuid;
    v_class_id := (v_class->>'id')::uuid;

    IF NOT v_class_trial_id = ANY(v_inserted_trial_ids) THEN
      RAISE EXCEPTION 'class trial_id % is not part of this show creation request', v_class_trial_id
        USING ERRCODE = '22023';
    END IF;

    -- num_hides is listed explicitly so a NULL payload records "judge sets it"
    -- rather than silently taking the column's DEFAULT 1.
    INSERT INTO public.classes (
      id, trial_id, name, level, element, section, entry_fee,
      max_entries, status, start_time, timer_mode, hides_known,
      distraction_count, num_areas, num_hides, time_limit_seconds, updated_at
    ) VALUES (
      v_class_id,
      v_class_trial_id,
      v_class->>'name',
      NULLIF(v_class->>'level', ''),
      NULLIF(v_class->>'element', ''),
      NULLIF(v_class->>'section', ''),
      NULLIF(v_class->>'entry_fee', '')::numeric,
      NULLIF(v_class->>'max_entries', '')::int,
      COALESCE(NULLIF(v_class->>'status', ''), 'upcoming'),
      NULLIF(v_class->>'start_time', '')::time,
      NULLIF(v_class->>'timer_mode', ''),
      NULLIF(v_class->>'hides_known', '')::boolean,
      NULLIF(v_class->>'distraction_count', '')::int,
      NULLIF(v_class->>'num_areas', '')::int,
      NULLIF(v_class->>'num_hides', '')::int,
      NULLIF(v_class->>'time_limit_seconds', '')::int,
      NOW()
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id INTO v_inserted_class_id;

    -- A conflicting class id under a different trial is another club's row.
    -- Under the SAME trial it is an ordinary idempotent re-run, which falls
    -- through to the judge-assignment guard below and stays a no-op.
    IF v_inserted_class_id IS NULL THEN
      SELECT trial_id INTO v_owner_trial_id
      FROM public.classes
      WHERE id = v_class_id
      FOR UPDATE;

      IF v_owner_trial_id IS DISTINCT FROM v_class_trial_id THEN
        RAISE EXCEPTION 'class % belongs to another trial', v_class_id
          USING ERRCODE = '42501';
      END IF;
    END IF;

    -- Class-level judge assignment. Only when (a) the class was freshly inserted
    -- (v_inserted_class_id is NULL on an ON CONFLICT no-op, keeping re-runs of
    -- this atomic function idempotent) and (b) the wizard assigned a judge to
    -- this class. person_id is the real column; status 'confirmed' is what the
    -- dashboard treats as active (ACTIVE_ASSIGNMENT_STATUSES).
    v_class_judge_id := NULLIF(v_class->>'judge_id', '')::uuid;
    IF v_inserted_class_id IS NOT NULL AND v_class_judge_id IS NOT NULL THEN
      INSERT INTO public.judge_assignments (
        person_id, show_id, trial_id, class_id, status, confirmed_at,
        created_at, updated_at
      ) VALUES (
        v_class_judge_id, v_show_id, v_class_trial_id, v_inserted_class_id,
        'confirmed', NOW(), NOW(), NOW()
      );
    END IF;
  END LOOP;

  RETURN v_show_id;
END;
$function$;

COMMENT ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) IS
  'Atomically creates a show, trials (incl. registry_id derived from the show organization and a pg_timezone_names-validated timezone, MYK9-831), classes (incl. the rule-derived num_hides hide count), and CLASS-LEVEL judge assignments (one judge_assignments row per class that carries p_classes[].judge_id). Accepts p_show.entry_open_time / entry_close_time (MYK9-2675, HH:MM, default 00:00 / 23:59) and p_show.style for premium experience style, p_show.junior_handler_fee (MYK9-662) and creates every show with online_entries_enabled true, ignoring p_show.online_entries_enabled (MYK9-2163; MYK9-979 used to read it), and p_show.publishes_own_premium (MYK9-2197, default false) so a club that publishes its own premium list can create an already-public show. Every ON CONFLICT no-op re-checks the pre-existing row''s owner under FOR UPDATE and raises 42501 on cross-tenant id re-use (SA-2026-07-30-01).';

REVOKE ALL ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. submit_show_entries, copied from its LATEST definition (20261201183700,
--    MYK9-2520); only the exhibitor open and close guards change.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_show_entries(p_show_id uuid, p_registration_id uuid, p_entries jsonb, p_submission_id uuid, p_payment_method text, p_payment jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_entry              jsonb;
  v_dog_id             uuid;
  v_class_id           uuid;
  v_handler_name       text;
  v_handler_person_id  uuid;
  v_dog_owner_id       uuid;
  v_caller_person_id   uuid;
  v_exhibitor_profile_id uuid;
  v_client_cents       int;
  v_junior_override    boolean;
  v_priced             record;
  v_submission_source  text;
  v_entry_status       text;

  -- timestamptz, NOT date: `shows.start_date` is a timestamptz stored at
  -- midnight UTC, and assigning it into a `date` casts through the session
  -- TimeZone. The UTC calendar date is the value every other reader of this
  -- column uses, so take it explicitly below instead of inheriting a GUC.
  v_show_start    timestamptz;
  v_server_fee    numeric;
  v_server_cents  int;

  v_show_club_id  uuid;
  v_show_open     timestamptz;
  v_show_close    timestamptz;
  -- MYK9-2675: the wall-clock times, and the two instants they resolve to in
  -- the show's zone (private.show_entry_window).
  v_show_open_time  time;
  v_show_close_time time;
  v_window_opens  timestamptz;
  v_window_closes timestamptz;
  v_show_tz       text;
  v_is_official   boolean;
  v_is_day_of_show boolean;
  v_online_entries boolean;

  v_trial_id      uuid;
  v_class_status  text;
  v_class_name    text;
  v_trial_name    text;
  v_class_running boolean;
  v_class_label   text;
  v_entry_id      uuid;
  v_capacity      record;
  v_entry_pairs   jsonb[] := '{}';
  v_outcomes      jsonb[] := '{}';

  v_result        jsonb;

  -- MYK9-677: the money received with this submission.
  v_created_cents   int := 0;
  v_pay_method      text;
  v_pay_received_on date;

  -- MYK9-1048: this entry's run position (NULL while its class has no order).
  v_run_order     int;

  -- MYK9-1010: the owner's address an AKC entry prints in the catalog.
  v_dog_label     text;
  v_has_owner     boolean;
  v_missing_parts text[];
  v_parts_text    text;
BEGIN
  SELECT s.start_date, s.club_id,
         s.entry_open_date, s.entry_close_date, s.online_entries_enabled,
         s.entry_open_time, s.entry_close_time,
         COALESCE(
           (SELECT t.timezone
              FROM public.trials t
             WHERE t.show_id = s.id
             ORDER BY t.date NULLS LAST, t.id
             LIMIT 1),
           'America/New_York'
         )
  INTO   v_show_start, v_show_club_id,
         v_show_open, v_show_close, v_online_entries,
         v_show_open_time, v_show_close_time, v_show_tz
  FROM   public.shows s
  WHERE  s.id = p_show_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'show % not found', p_show_id
      USING ERRCODE = '22023';
  END IF;

  -- MYK9-642 round 1. `trials.timezone` is plain text with no CHECK, so a bad
  -- value is storable, and `AT TIME ZONE <bad>` raises 22023 rather than
  -- degrading. The COALESCE above only covers NULL. Resolve the zone against
  -- public.timezone_names ONCE, here, so every expression below -- the entry-open
  -- and entry-close guards as well as the day-of rule -- is given a zone Postgres
  -- recognizes. Without it the two sides disagreed about what a malformed zone
  -- means: the client's `getTrialTimezone` (features/registries/helpers.ts)
  -- degrades and reports to Sentry, while this function aborted the whole
  -- submission at the desk.
  --
  -- The two are now closer but NOT identical, deliberately recorded rather than
  -- over-claimed: this match is case-sensitive and exact, while `AT TIME ZONE`
  -- and the client's `Intl.DateTimeFormat` both accept a differently-cased name
  -- (and `AT TIME ZONE` also accepts abbreviations like 'EDT'). So a stored
  -- 'america/chicago' would work before this line and falls back after it. No
  -- live row is affected -- `public.trials.timezone` holds only 'America/Chicago'
  -- (13) and 'America/New_York' (6), both exact -- and an exact IANA name is the
  -- only thing the app ever writes. Widen to `lower(n.name) = lower(v_show_tz)`
  -- if that ever stops being true.
  v_show_tz := COALESCE(
    (SELECT n.name FROM public.timezone_names n WHERE n.name = v_show_tz),
    'America/New_York'
  );

  v_is_official := (
    public.is_site_admin()
    OR public.is_show_secretary(p_show_id)
    OR public.is_show_club_admin(p_show_id)
  );

  -- MYK9-2520: money the desk says it already has is recorded only by a caller who may record
  -- money on this show. Anyone else is told so in plain words, before the ownership check and
  -- before anything is written, instead of a developer message (or, for a show official without
  -- the secretary role, money recorded where the ledger would refuse it). A client fee that is
  -- missing counts as above zero; one that understates the server's price is refused in the loop.
  IF (
       p_payment IS NOT NULL
       OR (
         p_payment_method IN ('secretary_paid', 'group_payment')
         AND EXISTS (
           SELECT 1
             FROM jsonb_array_elements(p_entries) e
            WHERE COALESCE((e->>'client_fee_cents')::int, 1) > 0
         )
       )
     )
     AND NOT private.can_record_show_payment(p_show_id) THEN
    RAISE EXCEPTION 'You can''t record a payment for this club''s show.'
      USING ERRCODE = '42501', HINT = 'desk_payment_not_allowed';
  END IF;

  SELECT p.id INTO v_caller_person_id
  FROM public.people p
  WHERE p.auth_user_id = auth.uid();

  SELECT ep.id
  INTO v_exhibitor_profile_id
  FROM public.enrollments en
  JOIN public.exhibitor_profiles ep ON ep.person_id = en.handler_id
  WHERE en.id = p_registration_id
    AND en.show_id = p_show_id
    AND (v_is_official OR en.handler_id = v_caller_person_id)
  LIMIT 1;

  IF NOT v_is_official AND v_exhibitor_profile_id IS NULL THEN
    RAISE EXCEPTION 'registration % does not belong to the caller', p_registration_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-677 (Codex round 10). The check above ties the enrollment to this show
  -- only for an exhibitor; an official of show A could pass an enrollment of
  -- show B and have A's entries (and, with p_payment, money) written onto it.
  -- Every write below touches this enrollment, so it must be THIS show's, for
  -- everyone. Locked here, before any write, so it cannot move under us.
  IF p_registration_id IS NOT NULL THEN
    PERFORM 1 FROM public.enrollments en
     WHERE en.id = p_registration_id AND en.show_id = p_show_id
       FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'registration % is not an enrollment on show %', p_registration_id, p_show_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('entrysubmission:' || p_submission_id::text));

  SELECT es.result INTO v_result
  FROM public.entry_submissions es
  WHERE es.id = p_submission_id;

  IF FOUND THEN
    IF v_result->>'registration_id' IS DISTINCT FROM p_registration_id::text THEN
      RAISE EXCEPTION 'submission % belongs to another registration', p_submission_id
        USING ERRCODE = '42501';
    END IF;
    RETURN v_result;
  END IF;

  -- MYK9-2675: exhibitors are held to the opening and closing MOMENTS, not the
  -- calendar days (docs/plan-entry-window-times.md section 2): the wall-clock
  -- time on the stored day in the show's zone, resolved to an instant. A
  -- displayed 5:00 PM close accepts through 17:00:59 and refuses from 17:01:00.
  -- With the backfilled 00:00 / 23:59 this is the old whole-day rule exactly.
  -- Officials stay exempt. The day-of rule below deliberately keeps the
  -- calendar-day reading (owner decision D1 (b), 2026-12-01).
  SELECT w.opens_at, w.closes_at
    INTO v_window_opens, v_window_closes
    FROM private.show_entry_window(
           p_show_id, v_show_open, v_show_open_time, v_show_close, v_show_close_time) w;

  IF NOT v_is_official
     AND v_window_opens IS NOT NULL
     AND now() < v_window_opens THEN
    RAISE EXCEPTION 'entry period has not opened for show %', p_show_id
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_official
     AND v_window_closes IS NOT NULL
     AND now() >= v_window_closes THEN
    RAISE EXCEPTION 'entry period has closed for show %', p_show_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-979: a show with online entries off takes no exhibitor (self-service)
  -- entries at all; exhibitors mail theirs in. Officials (site admin, show
  -- secretary, club admin) are exempt on the same v_is_official predicate as
  -- the window guards above, so mail-in and show-desk entry keep working.
  -- IS NOT TRUE: fail closed on anything but an explicit true.
  IF NOT v_is_official AND v_online_entries IS NOT TRUE THEN
    RAISE EXCEPTION 'online entries are not open for show %', p_show_id
      USING ERRCODE = '42501';
  END IF;

  IF p_payment_method IN ('waived', 'secretary_paid', 'group_payment') AND NOT v_is_official THEN
    RAISE EXCEPTION 'unauthorized payment method: % requires secretary or admin role', p_payment_method
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-677: money already received, recorded in the payments ledger in THIS
  -- transaction, so entries and payment commit or fail together. The record
  -- predicate is the ledger's own (restated: SECURITY DEFINER drops RLS), and
  -- the method must be the one the entries are written with.
  IF p_payment IS NOT NULL THEN
    IF NOT private.can_record_show_payment(p_show_id) THEN
      RAISE EXCEPTION 'not authorized to record payments for show %', p_show_id
        USING ERRCODE = '42501';
    END IF;
    v_pay_method := p_payment->>'method';
    IF v_pay_method IS NULL OR v_pay_method NOT IN ('cash', 'check')
       OR v_pay_method IS DISTINCT FROM p_payment_method THEN
      RAISE EXCEPTION 'a received payment is cash or check, matching the entries (got %, entries %)',
        v_pay_method, p_payment_method USING ERRCODE = '22023';
    END IF;
    IF p_registration_id IS NULL THEN
      RAISE EXCEPTION 'a received payment needs an enrollment' USING ERRCODE = '22023';
    END IF;
    v_pay_received_on := NULLIF(p_payment->>'received_on', '')::date;
  END IF;

  -- MYK9-642. ONE rule, evaluated once per submission so every entry in the
  -- same call lands in the same registry bucket even if the clock crosses
  -- midnight mid-loop. See the header for the rulebook citations and for why
  -- this is the entry-close deadline rather than the fee's old start-date test.
  --
  -- Placed HERE, after the replay short-circuit, so a submission that was
  -- already recorded returns its cached result without re-deriving anything.
  -- It is deliberately NOT relied on for timezone safety: the entry-open and
  -- entry-close guards above are `NOT v_is_official`-gated, so for an official
  -- this would be the FIRST `AT TIME ZONE v_show_tz` in the function and moving
  -- it below them buys nothing. The zone is validated against public.timezone_names
  -- where it is read instead, which is what actually makes a bad value safe --
  -- for the exhibitor guards too, which never had that protection.
  v_is_day_of_show := (
    (
      v_show_close IS NOT NULL
      AND (now() AT TIME ZONE v_show_tz)::date > (v_show_close AT TIME ZONE 'UTC')::date
    )
    OR (
      v_show_start IS NOT NULL
      AND (now() AT TIME ZONE v_show_tz)::date >= (v_show_start AT TIME ZONE 'UTC')::date
    )
  );

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    v_dog_id       := (v_entry->>'dog_id')::uuid;
    v_class_id     := (v_entry->>'class_id')::uuid;
    v_handler_name := v_entry->>'handler_name';
    v_handler_person_id := NULLIF(v_entry->>'handler_id', '')::uuid;
    v_client_cents := (v_entry->>'client_fee_cents')::int;
    -- MYK9-878: optional, default false, so older clients behave as before.
    -- Only a show secretary / site admin may set it (private.price_entry_fee
    -- raises 42501 for anyone else).
    v_junior_override := COALESCE((v_entry->>'junior_fee_override')::boolean, false);
    v_submission_source := COALESCE(
      NULLIF(v_entry->>'submission_source', ''),
      CASE WHEN v_is_official THEN 'organizer' ELSE 'self_service' END
    );

    IF v_submission_source NOT IN ('self_service', 'organizer', 'show_desk') THEN
      RAISE EXCEPTION 'invalid submission source: %', v_submission_source
        USING ERRCODE = '22023';
    END IF;

    IF v_submission_source IN ('organizer', 'show_desk') AND NOT v_is_official THEN
      RAISE EXCEPTION 'submission source % requires a show official', v_submission_source
        USING ERRCODE = '42501';
    END IF;

    IF v_handler_person_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.people p WHERE p.id = v_handler_person_id
    ) THEN
      RAISE EXCEPTION 'handler % not found', v_handler_person_id
        USING ERRCODE = '22023';
    END IF;

    IF NOT v_is_official AND v_handler_person_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.dogs d
      WHERE d.id = v_dog_id
        AND v_handler_person_id IN (d.owner_id, d.co_owner_id)
    ) THEN
      RAISE EXCEPTION 'caller cannot assign handler % for dog %', v_handler_person_id, v_dog_id
        USING ERRCODE = '42501';
    END IF;

    -- MYK9-824: a typed handler with no person match must never fall back to
    -- whoever is AT THE KEYBOARD. For a show official taking a mail-in or desk
    -- entry on someone else's behalf, that is staff, not a party to the entry
    -- -- defaulting to them silently reattributed the dog to the secretary
    -- (MYK9-819 dress rehearsal). Default to the dog's OWNER instead, which is
    -- also NULL-safe: `dogs.owner_id` is nullable, and a dog with no owner on
    -- file simply leaves `entries.handler_id` unset, which is what the
    -- acceptance criteria (and MYK9-665's decision to leave `handler_id` alone
    -- rather than invent a person) both call for.
    --
    -- The non-official branch is UNCHANGED: an exhibitor submitting their own
    -- entry with no explicit handler already has `v_caller_person_id` proven
    -- to equal the dog's owner by the ownership guard a few lines below, so
    -- this fallback was never the bug for that caller.
    IF v_handler_person_id IS NULL THEN
      IF v_is_official THEN
        SELECT d.owner_id INTO v_dog_owner_id FROM public.dogs d WHERE d.id = v_dog_id;
        v_handler_person_id := v_dog_owner_id;
      ELSE
        v_handler_person_id := v_caller_person_id;
      END IF;
    END IF;

    -- MYK9-841: staff keying an entry ON BEHALF of someone else is the
    -- reviewer, so the entry is accepted here instead of landing in her own
    -- review lane. Decided from v_is_official (the same caller-manages-the-
    -- show check every other staff-only branch above uses) plus dog
    -- OWNERSHIP -- not the resolved handler. A secretary can key HER OWN
    -- dog with an alternate handler as the handler_id (e.g. entering a dog
    -- she shows for someone else on paper); that is still her own entry,
    -- not one she is reviewing for someone else, so comparing
    -- v_handler_person_id to v_caller_person_id wrongly auto-accepted it.
    -- "Own" is dogs.owner_id = v_caller_person_id, the SAME rule the
    -- self-service authorization check below this loop uses (there via a
    -- people/auth.uid() join to the same owner_id column) -- deliberately
    -- NOT co_owner_id (Codex round 2, P1: an earlier revision of this
    -- classification counted co-owners too, so the two ownership rules in
    -- this function disagreed about what "own dog" means):
    --   - v_is_official = false                          -> exhibitor
    --     self-entry, unchanged ('submitted').
    --   - v_is_official = true, caller owns the dog       -> staff entering
    --     THEIR OWN dog, unchanged ('submitted') -- she is not reviewing
    --     herself, whoever the handler is.
    --   - v_is_official = true, caller does not own the
    --     dog                                             -> on-behalf-of,
    --     auto-accepted ('confirmed').
    -- Never derived from any client-supplied field.
    v_entry_status := CASE
      WHEN v_is_official AND NOT EXISTS (
        SELECT 1 FROM public.dogs d
        WHERE d.id = v_dog_id
          AND d.owner_id = v_caller_person_id
      )
        THEN 'confirmed'
      ELSE 'submitted'
    END;

    IF NOT v_is_official AND NOT EXISTS (
      SELECT 1
      FROM public.dogs d
      JOIN public.people p ON p.id = d.owner_id
      WHERE d.id = v_dog_id
        AND p.auth_user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'caller does not own dog %', v_dog_id
        USING ERRCODE = '42501';
    END IF;

    SELECT t.id, c.status, c.name, t.name
    INTO   v_trial_id, v_class_status, v_class_name, v_trial_name
    FROM   public.classes c
    JOIN   public.trials t ON t.id = c.trial_id
    WHERE  c.id = v_class_id
      AND  t.show_id = p_show_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'class % does not belong to show %', v_class_id, p_show_id
        USING ERRCODE = '22023';
    END IF;

    -- MYK9-516. Entry close is a DATE guard (entry_close_date, above). A class's
    -- own status is a separate axis: on show day the judge starts running a
    -- class and its status moves to 'in_progress', then 'completed', while the
    -- close date may still be days away. Without this the wizard could commit an
    -- entry into a ring that is already running -- a refund and a secretary
    -- phone call, on the money path.
    --
    -- Officials are exempt, on the same v_is_official predicate the entry-open,
    -- entry-close and payment-method guards already use: a secretary taking a
    -- gate entry for a class in the ring is the normal late-entry case. (Product
    -- rule assumed pending Richard's confirmation -- recorded on MYK9-516.)
    --
    -- ERRCODE 42501 matches the sibling non-official guards in this function, so
    -- PostgREST answers 403 and the RAISE message -- not a generic one -- is
    -- what the wizard shows: `submitShowEntries` wraps the PostgREST error with
    -- `createDatabaseError`, which keeps `message`, and `submitPaymentStep`
    -- toasts `getErrorMessage(error)`. The message is therefore exhibitor-facing
    -- prose, deliberately, and is asserted verbatim by
    -- supabase/tests/submit_entries_started_class_test.sql.
    -- Which class, in words. One stale cart line otherwise fails the whole
    -- submission with a message naming nothing, and the exhibitor has to guess
    -- which of five chips to remove.
    v_class_label := COALESCE(NULLIF(v_class_name, ''), 'This class')
      || COALESCE(' (' || NULLIF(v_trial_name, '') || ')', '');

    -- `classes.status` LAGS. `refresh_class_scoring_state` writes 'in_progress'
    -- only once the first score lands, so from the moment dogs are in the ring
    -- until somebody scores one the column still reads 'upcoming' -- the exact
    -- window an exhibitor is most likely to be entering a class being judged.
    -- Ringside never trusts the column alone either (`getEffectiveClassStatus`
    -- derives it from `is_in_ring` and scoring state), so neither does this.
    --
    -- The scored predicate is `is_scored = true`, copied from the LATEST
    -- definition of public.refresh_class_scoring_state
    -- (20260904160000_exclude_absent_entries_from_class_rollup.sql), not invented
    -- here: two notions of "this class has been scored" would drift.
    SELECT EXISTS (
      SELECT 1
      FROM   public.entries e
      WHERE  e.class_id = v_class_id
        AND  e.deleted_at IS NULL
        AND  (e.is_in_ring IS TRUE OR e.is_scored IS TRUE)
    )
    INTO v_class_running;

    -- No NOT v_is_official here, deliberately. A cancelled class is not running
    -- late, it is not happening: no ring, no judge, no paperwork. The official
    -- carve-out below exists for a desk entry into a class that IS running and
    -- has nothing to offer here, so nobody may buy an entry into a cancelled
    -- class. (Assumed product rule, recorded on MYK9-516 with the other one.)
    IF v_class_status = 'cancelled' THEN
      RAISE EXCEPTION 'This class was cancelled, so it can no longer be entered: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    IF NOT v_is_official AND (v_class_status = 'in_progress' OR v_class_running) THEN
      RAISE EXCEPTION 'This class has already started, so it can no longer be entered online. Contact the show secretary about a late entry: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    IF NOT v_is_official AND v_class_status = 'completed' THEN
      RAISE EXCEPTION 'This class has finished, so it can no longer be entered: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    -- MYK9-1010 (header §1-§4): an AKC class needs the owner's full address.
    -- Resolved per trial, a blank registry being AKC, as the registration
    -- trigger and the client's getTrialRegistry resolve it.
    IF (
      SELECT coalesce(nullif(btrim(t.registry_id), ''), 'AKC')
      FROM public.trials t
      WHERE t.id = v_trial_id
    ) = 'AKC' THEN
      SELECT coalesce(nullif(btrim(d.call_name), ''), nullif(btrim(d.name), ''), 'This dog'),
             p.id IS NOT NULL,
             array_remove(ARRAY[
               CASE WHEN btrim(coalesce(p.street_address, '')) = '' THEN 'street address' END,
               CASE WHEN btrim(coalesce(p.city, '')) = '' THEN 'city' END,
               CASE WHEN btrim(coalesce(p.state, '')) = '' THEN 'state or province' END,
               CASE WHEN btrim(coalesce(p.zip_code, '')) = '' THEN 'ZIP or postal code' END
             ], NULL)
      INTO   v_dog_label, v_has_owner, v_missing_parts
      FROM   public.dogs d
      LEFT JOIN public.people p ON p.id = d.owner_id
      WHERE  d.id = v_dog_id;

      IF FOUND AND NOT v_has_owner THEN
        RAISE EXCEPTION '% has no owner on file. AKC prints the owner''s name and address in the marked catalog, so add the owner before entering an AKC trial.', v_dog_label
          USING ERRCODE = '23514', HINT = 'owner_address_required';
      END IF;

      IF FOUND AND cardinality(v_missing_parts) > 0 THEN
        -- "a", "a and b", "a, b and c" -- the client's formatPartList.
        v_parts_text := CASE
          WHEN cardinality(v_missing_parts) = 1 THEN v_missing_parts[1]
          ELSE array_to_string(v_missing_parts[1:cardinality(v_missing_parts) - 1], ', ')
               || ' and ' || v_missing_parts[cardinality(v_missing_parts)]
        END;
        RAISE EXCEPTION 'Add the owner''s % to enter % in an AKC trial. AKC prints the owner''s address in the marked catalog.', v_parts_text, v_dog_label
          USING ERRCODE = '23514', HINT = 'owner_address_required';
      END IF;
    END IF;

    -- MYK9-878: the fee comes from the ONE pricing function (the day-of /
    -- pre-entry / class fee chain that used to live here moved into it
    -- verbatim, with its comments). It also decides whether this entry is
    -- charged the show's junior handler fee; see the header.
    SELECT * INTO v_priced
      FROM private.price_entry_fee(
        p_show_id, v_class_id, v_is_day_of_show, v_junior_override
      );
    v_server_fee := v_priced.fee;

    v_server_cents := ROUND(v_server_fee * 100)::int;
    IF v_client_cents IS NOT NULL AND v_client_cents < v_server_cents THEN
      RAISE EXCEPTION 'fee mismatch: client sent % cents, server requires % cents',
        v_client_cents, v_server_cents
        USING ERRCODE = '22023';
    END IF;

    SELECT *
    INTO v_capacity
    FROM public.evaluate_entry_capacity(
      v_class_id,
      v_dog_id,
      v_exhibitor_profile_id,
      v_handler_person_id,
      v_submission_source,
      v_is_official
    );

    IF v_capacity.outcome = 'waitlisted' THEN
      v_outcomes := array_append(v_outcomes, jsonb_build_object(
        'dog_id', v_dog_id,
        'class_id', v_class_id,
        'outcome', 'waitlisted',
        'entry_id', NULL,
        'waitlist_entry_id', v_capacity.waitlist_entry_id,
        'waitlist_position', v_capacity.waitlist_position,
        'fee_cents', 0,
        'capacity_override', false,
        'denial_reason', NULL
      ));
      CONTINUE;
    END IF;

    IF v_capacity.outcome = 'denied' THEN
      v_outcomes := array_append(v_outcomes, jsonb_build_object(
        'dog_id', v_dog_id,
        'class_id', v_class_id,
        'outcome', 'denied',
        'entry_id', NULL,
        'waitlist_entry_id', NULL,
        'waitlist_position', NULL,
        'fee_cents', 0,
        'capacity_override', false,
        'denial_reason', v_capacity.denial_reason
      ));
      CONTINUE;
    END IF;

    -- MYK9-1048: an entry into a class that already has a run order joins the
    -- END of that order, as the offline late-entry writer does (#2815). A class
    -- with no order yet stays unset. Computed here, after the capacity decision,
    -- so a waitlisted or denied line consumes no position; and computed per
    -- line, so a second dog into the same class in this submission sees the
    -- first one's row (same transaction) and takes the next position.
    v_run_order := private.next_entry_run_order(v_class_id);

    INSERT INTO public.entries (
      show_id,
      trial_id,
      class_id,
      dog_id,
      handler,
      handler_id,
      entry_fee,
      entry_status,
      payment_status,
      payment_method,
      submitted_at,
      registration_id,
      capacity_override,
      is_day_of_show,
      junior_fee_override_by,
      run_order
    )
    VALUES (
      p_show_id,
      v_trial_id,
      v_class_id,
      v_dog_id,
      v_handler_name,
      v_handler_person_id,
      v_server_fee,
      v_entry_status,
      CASE
        WHEN p_payment_method IN ('secretary_paid', 'group_payment') THEN 'paid'
        WHEN p_payment_method IN ('waived') THEN 'waived'
        ELSE 'pending'
      END,
      p_payment_method,
      now(),
      p_registration_id,
      COALESCE(v_capacity.capacity_override, false),
      v_is_day_of_show,
      CASE WHEN v_junior_override AND v_priced.junior_fee_applied THEN v_caller_person_id END,
      v_run_order
    )
    RETURNING id INTO v_entry_id;
    v_created_cents := v_created_cents + v_server_cents;

    v_entry_pairs := array_append(v_entry_pairs,
      jsonb_build_object('entry_id', v_entry_id, 'dog_id', v_dog_id));
    v_outcomes := array_append(v_outcomes, jsonb_build_object(
      'dog_id', v_dog_id,
      'class_id', v_class_id,
      'outcome', 'created',
      'entry_id', v_entry_id,
      'waitlist_entry_id', NULL,
      'waitlist_position', NULL,
      'fee_cents', v_server_cents,
      'junior_fee_applied', v_priced.junior_fee_applied,
      'capacity_override', COALESCE(v_capacity.capacity_override, false),
      'denial_reason', NULL
    ));
  END LOOP;

  -- MYK9-1634: the form's total is the database's. trg_entries_refresh_enrollment_total
  -- recomputed it as each entry above was inserted (waived entries never count) and
  -- reopened a settled form the add-on left owing. What is left is the submission's own
  -- status, decided here in the same transaction instead of a second client write.
  IF p_registration_id IS NOT NULL AND cardinality(v_entry_pairs) > 0 THEN
    IF p_payment IS NOT NULL THEN
      -- MYK9-677: the created entries' server fees are the amount received. The ledger
      -- core records the payment and moves paid_amount and payment_status once. Keyed on
      -- the submission id, so the replay branch above (which returns the stored result
      -- before reaching this) and a direct retry of the key can never record it twice.
      IF v_created_cents > 0 THEN
        UPDATE public.enrollments
           SET payment_method = v_pay_method,
               updated_at = now()
         WHERE id = p_registration_id;

        PERFORM private.record_enrollment_payment_core(
          p_registration_id, 'payment', v_created_cents / 100.0, v_pay_method, v_pay_received_on,
          NULLIF(btrim(p_payment->>'reference'), ''), NULL, p_submission_id
        );
      END IF;
    ELSIF p_payment_method IN ('secretary_paid', 'group_payment') THEN
      -- Paid outside the desk ledger (the entries above went in as 'paid'): the form
      -- records the money, and is paid once the money received (desk and card) covers what it owes.
      UPDATE public.enrollments en
         SET paid_amount = COALESCE(en.paid_amount, 0) + v_created_cents / 100.0,
             payment_status = CASE
               WHEN (COALESCE(en.paid_amount, 0) + v_created_cents / 100.0
                     - COALESCE(en.refund_amount, 0)) * 100 + en.card_covered_cents
                    >= COALESCE(en.total_amount, 0)
               THEN 'paid'
               ELSE 'pending'
             END,
             payment_method = p_payment_method,
             updated_at = now()
       WHERE en.id = p_registration_id;
    ELSIF p_payment_method = 'waived' THEN
      -- A form that owes nothing and holds nothing is waived. A waived add-on onto a form
      -- with money or fees is money-neutral: nothing about the form changes.
      UPDATE public.enrollments en
         SET payment_status = 'waived',
             payment_method = 'waived',
             updated_at = now()
       WHERE en.id = p_registration_id
         AND en.payment_status = 'pending'
         AND COALESCE(en.total_amount, 0) = 0
         AND COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0) = 0;
    ELSIF p_payment_method IS NOT NULL THEN
      -- How the exhibitor will pay, recorded while the form still owes. A settled form's
      -- method says how its money arrived and is not relabelled. MYK9-2149: an add-on onto a
      -- form that holds money is submitted with no method at all (no money changed hands, so
      -- no channel is named); it leaves the form's recorded method as it is.
      UPDATE public.enrollments en
         SET payment_method = p_payment_method,
             updated_at = now()
       WHERE en.id = p_registration_id
         AND en.payment_status = 'pending'
         AND en.payment_method IS DISTINCT FROM p_payment_method;
    END IF;
  END IF;

  v_result := jsonb_build_object(
    'entries', to_jsonb(v_entry_pairs),
    'outcomes', to_jsonb(v_outcomes),
    'registration_id', p_registration_id,
    'submission_id', p_submission_id
  );

  INSERT INTO public.entry_submissions (id, result)
  VALUES (p_submission_id, v_result);

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_show_entries(uuid, uuid, jsonb, uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_show_entries(uuid, uuid, jsonb, uuid, text, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. update_own_entry_jump_height, copied from its LATEST definition
--    (20261002151829, MYK9-939); only the entry-close test changes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_own_entry_jump_height(
  p_entry_id uuid,
  p_jump_height text,
  p_expected_version integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_person_id uuid;
  v_show_id uuid;
  v_dog_id uuid;
  v_handler_id uuid;
  v_entry_status text;
  v_deleted_at timestamptz;
  v_check_in_status text;
  v_is_in_ring boolean;
  v_is_scored boolean;
  v_current_version integer;
  v_is_manager boolean;
  v_is_owner boolean;
  v_show_found boolean;
  v_show_deleted_at timestamptz;
  v_show_close timestamptz;
  v_show_close_time time;
  v_show_closes_at timestamptz;
  v_jump_height text;
  v_new_version integer;
  -- Statuses an entry may still be EDITED from by its own exhibitor. Identical
  -- to `v_withdrawable_statuses` in 20260915203300 and to
  -- OWNER_WITHDRAWABLE_ENTRY_STATUSES in
  -- apps/myk9show/src/services/database/entries/withdrawEligibility.ts: one
  -- "own entry, still editable" predicate, three copies that must agree.
  -- `paid` is an ENTRY_STATUS in the pending bucket, not a money fact. Both
  -- spellings of each secretary-decision request status are listed because
  -- entries_entry_status_check admits both and the live column holds the
  -- hyphenated form.
  v_editable_statuses constant text[] := ARRAY[
    'no-status', 'draft', 'submitted', 'paid', 'confirmed',
    'pending-payment', 'promotion-expired',
    'scratch-requested', 'scratch_requested',
    'move-up-requested', 'move_up_requested'
  ];
  -- The only check_in_status values that mean the dog is NOT yet at the show.
  -- Listing the permitted pair (rather than the day-of values to block) means a
  -- value added to `entries_check_in_status_check` later fails CLOSED rather
  -- than opening a new self-edit window.
  v_pre_show_check_in constant text[] := ARRAY['no-status', 'pulled'];
BEGIN
  -- 1. Validate the one value this function writes. `entries.jump_height` is a
  -- free TEXT column with no CHECK constraint, and the heights a show offers are
  -- per-show data (`shows.jump_heights`), so this deliberately does NOT enforce
  -- an enum: a rule invented over a free-text column is exactly how the
  -- `label-rule-vs-real-columns` lesson rewrote live data. What it DOES enforce
  -- is that the column is never blanked or stuffed: NULL and whitespace are
  -- rejected, and the value is trimmed and length-capped.
  v_jump_height := btrim(coalesce(p_jump_height, ''));
  IF v_jump_height = '' THEN
    RAISE EXCEPTION 'update_own_entry_jump_height requires a jump height'
      USING errcode = '22023';
  END IF;
  IF length(v_jump_height) > 32 THEN
    RAISE EXCEPTION 'Jump height is too long' USING errcode = '22023';
  END IF;

  SELECT e.show_id, e.dog_id, e.handler_id, e.entry_status, e.deleted_at,
         e.check_in_status, coalesce(e.is_in_ring, false),
         coalesce(e.is_scored, false), e.version
    INTO v_show_id, v_dog_id, v_handler_id, v_entry_status, v_deleted_at,
         v_check_in_status, v_is_in_ring, v_is_scored, v_current_version
    FROM public.entries e
   WHERE e.id = p_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  -- 2. Resolve the caller. NULL for an anon / ringside-passcode session, which
  -- can never own an entry -- the EXECUTE grant already excludes anon.
  SELECT p.id
    INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  -- 3. Restate the `entries_update` policy verbatim for the manager tier, so the
  -- secretary use of EntryEditDialog (EntryManagementPage) behaves exactly as it
  -- does today -- including late corrections after entry close.
  v_is_manager := coalesce(public.can_manage_show(v_show_id), false);

  -- 4. Owner tier: the same scope `entries_select` grants an exhibitor over
  -- their own row (listed handler, dog owner), plus the co-owner arm the other
  -- exhibitor write RPCs carry.
  v_is_owner := v_caller_person_id IS NOT NULL AND (
    coalesce(v_handler_id = v_caller_person_id, false)
    OR EXISTS (
      SELECT 1 FROM public.dogs d
       WHERE d.id = v_dog_id
         AND (d.owner_id = v_caller_person_id OR d.co_owner_id = v_caller_person_id)
    )
  );

  IF (v_is_manager OR v_is_owner) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to update entry %', p_entry_id
      USING errcode = '42501';
  END IF;

  -- 5. Owner-only limits. A manager is bound only by the policy restated in
  -- step 3 (they already own the day-of correction tooling for these cases).
  IF NOT v_is_manager THEN
    IF v_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Entry % has been removed', p_entry_id USING errcode = '42501';
    END IF;

    -- The show itself. A definer function drops RLS entirely, so the soft-delete
    -- filter every read path applies has to be explicit here.
    SELECT true, s.deleted_at, s.entry_close_date, s.entry_close_time
      INTO v_show_found, v_show_deleted_at, v_show_close, v_show_close_time
      FROM public.shows s
     WHERE s.id = v_show_id;

    IF NOT coalesce(v_show_found, false) OR v_show_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Entry % has been removed', p_entry_id USING errcode = '42501';
    END IF;

    IF NOT (v_entry_status = ANY (v_editable_statuses)) THEN
      RAISE EXCEPTION 'Entry % can no longer be edited from status %',
        p_entry_id, v_entry_status
        USING errcode = '42501';
    END IF;

    IF v_is_scored THEN
      RAISE EXCEPTION 'Entry % has been scored and can no longer be edited', p_entry_id
        USING errcode = '42501';
    END IF;

    -- `self_checkin_entry` writes ONLY check_in_status and leaves entry_status
    -- 'confirmed', so without this an exhibitor standing at the gate passes
    -- every guard above and changes their own jump height mid-show.
    IF v_is_in_ring
       OR (v_check_in_status IS NOT NULL
           AND NOT (v_check_in_status = ANY (v_pre_show_check_in))) THEN
      RAISE EXCEPTION 'Entry % is checked in at the show; ask the secretary to change it',
        p_entry_id USING errcode = '42501';
    END IF;

    -- Entry close, with the SAME boundary semantics as submit_show_entries'
    -- exhibitor close guard (MYK9-2675): `entry_close_date` is a timestamptz
    -- holding midnight UTC of the intended close DAY, `entry_close_time` the
    -- wall-clock time on it, and "closed" means now() has reached the closing
    -- moment (that minute plus one) in the show's primary-trial timezone, from
    -- private.show_entry_window. A NULL close date never closes.
    SELECT w.closes_at
      INTO v_show_closes_at
      FROM private.show_entry_window(
             v_show_id, NULL, NULL, v_show_close, v_show_close_time) w;

    IF v_show_closes_at IS NOT NULL AND now() >= v_show_closes_at THEN
      RAISE EXCEPTION 'Entries have closed for this show; ask the secretary to change entry %',
        p_entry_id USING errcode = '42501';
    END IF;
  END IF;

  -- 6. Optimistic concurrency, same contract as withdraw_own_entry and
  -- ringside_update_entry: the authoritative current version rides in DETAIL so
  -- the client can advance its token instead of regenerating the same
  -- conflicting write forever. NULL means "no precondition" -- never 0, which is
  -- a real version (MYK9-583).
  IF p_expected_version IS NOT NULL AND v_current_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'Version conflict updating entry % (expected %)',
      p_entry_id, p_expected_version
      USING errcode = '40001', detail = v_current_version::text;
  END IF;

  -- 7. Apply. Exactly one column plus updated_at; `version` is bumped by
  -- trg entries_version_increment (BEFORE UPDATE), so the RETURNING value is
  -- already the new token.
  UPDATE public.entries e
     SET jump_height = v_jump_height,
         updated_at = now()
   WHERE e.id = p_entry_id
     AND (p_expected_version IS NULL OR e.version = p_expected_version)
  RETURNING e.version INTO v_new_version;

  IF v_new_version IS NULL THEN
    SELECT e.version INTO v_current_version FROM public.entries e WHERE e.id = p_entry_id;
    IF FOUND THEN
      RAISE EXCEPTION 'Version conflict updating entry % (expected %)',
        p_entry_id, p_expected_version
        USING errcode = '40001', detail = v_current_version::text;
    END IF;
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  RETURN v_new_version;
END;
$$;

COMMENT ON FUNCTION public.update_own_entry_jump_height(uuid, text, integer) IS
  'MYK9-561: owner-scoped jump-height correction on an own entry before entry '
  'close. Restates entries_update for managers and (exceeding) entries_select '
  'scope for owners; definer, so every filter is explicit. The column allow-list '
  'is the signature: this function writes jump_height and nothing else. Called '
  'directly by the client and awaited: online-only, not queued through the '
  'replication MutationManager.';

REVOKE ALL ON FUNCTION public.update_own_entry_jump_height(uuid, text, integer) FROM public;
REVOKE ALL ON FUNCTION public.update_own_entry_jump_height(uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_own_entry_jump_height(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_own_entry_jump_height(uuid, text, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. request_own_entry_class_change, copied from its LATEST definition
--    (20261128043700, MYK9-2425); only the entries-closed test changes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_own_entry_class_change(
  p_entry_id uuid,
  p_target_class_id uuid,
  p_reason text,
  p_expected_version integer DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_person_id uuid;
  v_show_id uuid;
  v_dog_id uuid;
  v_handler_id uuid;
  v_class_id uuid;
  v_entry_status text;
  v_deleted_at timestamptz;
  v_check_in_status text;
  v_is_in_ring boolean;
  v_is_scored boolean;
  v_current_version integer;
  v_is_owner boolean;
  v_reason text;
  v_show_finished boolean;
  v_entries_closed boolean;
  v_allow_after_close boolean;
  v_allow_same_day boolean;
  v_source_trial_id uuid;
  v_source_trial_date date;
  v_target_trial_id uuid;
  v_target_trial_date date;
  v_target_show_id uuid;
  v_target_class_status text;
  v_avail record;
  v_judge_day_full boolean;
  v_updated_id uuid;
  v_new_version integer;
  -- A request is made by an ACCEPTED entry that has not been to the ring.
  -- Pending-acceptance entries are refused the same way move_up_entry refuses
  -- them (MYK9-980), and 'confirmed' is also what a decline restores, so a
  -- taken-back or declined request always returns the entry to where it was.
  v_pre_show_check_in constant text[] := ARRAY['no-status'];
BEGIN
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  IF v_reason IS NULL OR v_reason NOT IN ('finished_level', 'wrong_level', 'wrong_section') THEN
    RAISE EXCEPTION 'request_own_entry_class_change: p_reason must be finished_level, wrong_level or wrong_section'
      USING errcode = '22023';
  END IF;

  SELECT e.show_id, e.dog_id, e.handler_id, e.class_id, e.entry_status,
         e.deleted_at, e.check_in_status, coalesce(e.is_in_ring, false),
         coalesce(e.is_scored, false), e.version
    INTO v_show_id, v_dog_id, v_handler_id, v_class_id, v_entry_status,
         v_deleted_at, v_check_in_status, v_is_in_ring,
         v_is_scored, v_current_version
    FROM public.entries e
   WHERE e.id = p_entry_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  -- Owner tier only: the same scope entries_select grants an exhibitor over
  -- their own row (listed handler, dog owner, dog co-owner). A secretary who is
  -- not also the owner has her own Change class and is refused here, so this
  -- function can never be used to ask on someone else's behalf. An anon or
  -- ringside-passcode session resolves to no person and is refused too.
  SELECT p.id
    INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  v_is_owner := v_caller_person_id IS NOT NULL AND (
    coalesce(v_handler_id = v_caller_person_id, false)
    OR EXISTS (
      SELECT 1 FROM public.dogs d
       WHERE d.id = v_dog_id
         AND (d.owner_id = v_caller_person_id OR d.co_owner_id = v_caller_person_id)
    )
  );

  IF v_is_owner IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to request a class change for entry %', p_entry_id
      USING errcode = '42501';
  END IF;

  IF v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Entry % has been removed', p_entry_id USING errcode = '42501';
  END IF;

  -- Same definition of "finished" as withdraw_own_entry (MYK9-778).
  SELECT coalesce(
           s.status = 'completed'
           OR (now() AT TIME ZONE w.tz)::date
              > (coalesce(s.end_date, s.start_date) AT TIME ZONE 'UTC')::date,
           false),
         -- MYK9-2675: entries are closed once now() has reached the closing moment
         -- (the closing time on entry_close_date, plus its minute, in the show's
         -- zone; private.show_entry_window). No close date: not closed.
         coalesce(w.closes_at IS NOT NULL AND now() >= w.closes_at, false),
         s.allow_class_changes_after_close,
         s.allow_same_day_move_ups
    INTO v_show_finished, v_entries_closed, v_allow_after_close, v_allow_same_day
    FROM public.shows s
    LEFT JOIN LATERAL private.show_entry_window(
           s.id, s.entry_open_date, s.entry_open_time,
           s.entry_close_date, s.entry_close_time) w ON true
   WHERE s.id = v_show_id;

  IF coalesce(v_show_finished, false) THEN
    RAISE EXCEPTION 'Entry % cannot change class: the show has finished', p_entry_id
      USING errcode = 'MK006';
  END IF;

  -- The show's switch. Before entries close it does not apply.
  IF v_entries_closed AND v_allow_after_close IS NOT TRUE THEN
    RAISE EXCEPTION 'This show does not take class change requests after entries close.'
      USING errcode = '22023', hint = 'class_changes_not_allowed';
  END IF;

  IF coalesce(v_entry_status, '') = 'move-up-requested' THEN
    RAISE EXCEPTION 'This entry already has a class change request. Take it back before asking again.'
      USING errcode = '22023', hint = 'request_already_open';
  END IF;

  IF coalesce(v_entry_status, '') <> 'confirmed' THEN
    RAISE EXCEPTION 'Entry % cannot ask for a class change from status %', p_entry_id, v_entry_status
      USING errcode = '22023', hint = 'entry_not_accepted';
  END IF;

  IF v_is_scored
     OR v_is_in_ring
     OR (v_check_in_status IS NOT NULL AND NOT (v_check_in_status = ANY (v_pre_show_check_in))) THEN
    RAISE EXCEPTION 'Entry % has already started at the show and cannot change class', p_entry_id
      USING errcode = '22023', hint = 'entry_started';
  END IF;

  -- The class asked for: same show, still there, and not the class the dog is in.
  SELECT t.show_id, c.status, t.id, t.date
    INTO v_target_show_id, v_target_class_status, v_target_trial_id, v_target_trial_date
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
   WHERE c.id = p_target_class_id
     AND c.deleted_at IS NULL
     AND t.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That class no longer exists.' USING errcode = 'P0002';
  END IF;

  IF v_target_show_id IS DISTINCT FROM v_show_id THEN
    RAISE EXCEPTION 'An entry can only ask for a class in its own show.' USING errcode = '22023';
  END IF;

  IF p_target_class_id = v_class_id THEN
    RAISE EXCEPTION 'That entry is already in this class.' USING errcode = '22023';
  END IF;

  -- MYK9-2425, switch 2. When the show does not allow move-ups between trials on
  -- the same day, refuse a target class in ANOTHER trial of the entry's current
  -- trial date, whatever the reason: a lateral or move-down into a second trial the
  -- same day is rare, and one simple rule is easier for a club to explain than a
  -- level ranking the server does not have. It applies before and after entries
  -- close. The secretary's own Change class (move_up_entry) never reads it.
  IF v_allow_same_day IS NOT TRUE THEN
    SELECT t.id, t.date
      INTO v_source_trial_id, v_source_trial_date
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
     WHERE c.id = v_class_id;

    IF v_source_trial_id IS DISTINCT FROM v_target_trial_id
       AND v_source_trial_date IS NOT DISTINCT FROM v_target_trial_date
       AND v_target_trial_date IS NOT NULL THEN
      RAISE EXCEPTION 'This show does not take requests to move up to another trial on the same day.'
        USING errcode = '22023', hint = 'same_day_move_ups_not_allowed';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.entries x
     WHERE x.dog_id = v_dog_id
       AND x.class_id = p_target_class_id
       AND x.deleted_at IS NULL
       AND x.entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text])
  ) THEN
    RAISE EXCEPTION 'This dog is already entered in that class.' USING errcode = '22023';
  END IF;

  -- Full and started are the server's own answers (class_entry_availability,
  -- the reader the wizard and the submit share), never a client count. A class
  -- is full when the class or its judge's day is at its limit, WHETHER OR NOT
  -- it takes a wait list: a class change never joins a wait list, and it never
  -- adds an entry. The exhibitor's own cart holds are not counted against them.
  SELECT a.*
    INTO v_avail
    FROM public.class_entry_availability(
           ARRAY[p_target_class_id], (SELECT auth.uid()), true) a;

  IF v_avail.self_service_block IN ('cancelled', 'finished')
     OR lower(coalesce(v_target_class_status, '')) IN ('complete', 'completed', 'cancelled', 'canceled') THEN
    RAISE EXCEPTION 'That class is finished or cancelled and cannot take a changed entry.'
      USING errcode = '22023', hint = 'class_closed';
  END IF;

  IF v_avail.self_service_block = 'started' OR coalesce(v_avail.has_started, false) THEN
    RAISE EXCEPTION 'That class has already started and cannot take a changed entry.'
      USING errcode = '22023', hint = 'class_started';
  END IF;

  -- The judge day is judged NET of the entry being moved: when the source class
  -- is on the same judge day (same judge, same date), this entry already holds one
  -- of that day's seats, so the change adds nobody to it and is not refused for a
  -- day that is exactly full. Raw figures, not the clamped day_remaining, so a day
  -- already over its limit still reads as full. A missing figure is full.
  SELECT coalesce(bool_or(
           coalesce(t.day_capacity - t.day_taken - t.day_mail_in_reserved, 0)
           + CASE WHEN EXISTS (
                    SELECT 1
                      FROM public.class_judge_day_capacity(
                             ARRAY[v_class_id], (SELECT auth.uid()), true) s
                     WHERE s.judge_id = t.judge_id
                       AND s.show_date = t.show_date
                  ) THEN 1 ELSE 0 END <= 0), false)
    INTO v_judge_day_full
    FROM public.class_judge_day_capacity(
           ARRAY[p_target_class_id], (SELECT auth.uid()), true) t;

  IF coalesce(v_avail.class_full, false) OR v_judge_day_full THEN
    RAISE EXCEPTION 'That class is full.' USING errcode = '22023', hint = 'class_full';
  END IF;

  -- Optimistic concurrency, same contract as withdraw_own_entry.
  IF p_expected_version IS NOT NULL AND v_current_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'Version conflict requesting a class change for entry % (expected %)',
      p_entry_id, p_expected_version
      USING errcode = '40001', detail = v_current_version::text;
  END IF;

  UPDATE public.entries e
     SET entry_status = 'move-up-requested',
         move_up_requested = true,
         class_change_target_class_id = p_target_class_id,
         class_change_reason = v_reason,
         class_change_requested_at = now(),
         updated_at = now()
   WHERE e.id = p_entry_id
     AND (p_expected_version IS NULL OR e.version = p_expected_version)
  RETURNING e.id INTO v_updated_id;

  IF v_updated_id IS NULL THEN
    SELECT e.version INTO v_current_version FROM public.entries e WHERE e.id = p_entry_id;
    IF FOUND THEN
      RAISE EXCEPTION 'Version conflict requesting a class change for entry % (expected %)',
        p_entry_id, p_expected_version
        USING errcode = '40001', detail = v_current_version::text;
    END IF;
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  SELECT e.version INTO v_new_version FROM public.entries e WHERE e.id = p_entry_id;
  RETURN v_new_version;
END;
$$;

COMMENT ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) IS
  'MYK9-1929: an exhibitor asks to move their OWN confirmed entry to another class of the same show. '
  'Records the target class, the reason (finished_level | wrong_level | wrong_section) and the time, and '
  'sets entry_status = move-up-requested, which the secretary''s Move-ups list already reads. Refuses a '
  'caller who is not the entry''s handler, dog owner or co-owner (a secretary has her own Change class), '
  'a full class (class or judge day), a started, finished or cancelled class, and, once entries have '
  'closed (the closing time, MYK9-2675), a show whose allow_class_changes_after_close is false, and (MYK9-2425) a class in another trial on the same day when allow_same_day_move_ups is false. Moves nothing and charges nothing: '
  'the secretary accepts through move_up_entry. Online only, awaited by the client.';

REVOKE ALL ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
