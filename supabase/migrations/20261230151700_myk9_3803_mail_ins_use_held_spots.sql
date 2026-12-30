-- =============================================================================
-- MYK9-3803: an entry show staff add uses one of the spots held for mail-ins.
--
-- get_judge_day_capacity_live held the full fixed or percentage number however
-- many mail-ins were already keyed, so online entry closed that many spots early.
--
-- entries.mail_in_spot records who added the entry. The trigger sets it:
--   added by the show's secretary, club admin or a site admin -> true,
--     except through the exhibitor flow (submission source 'self_service');
--   added by anyone else                                      -> false;
--   a class move keeps the source entry's value;
--   a server write with no signed-in user keeps what it sent (else false).
-- A wait-list promotion sets it from waitlist_entries.joined_via.
-- Existing rows stay NULL and use no held spot (no show holds any, 2026-12-30).
--
-- A mailed wait-list row may be offered into a held spot.
--
-- No client SELECT grant: only SECURITY DEFINER readers use it. Each re-created
-- function is its latest definition with only the MYK9-3803 lines changed.
-- =============================================================================

SET lock_timeout = '5s';

ALTER TABLE public.entries ADD COLUMN IF NOT EXISTS mail_in_spot boolean;

COMMENT ON COLUMN public.entries.mail_in_spot IS
  'MYK9-3803: TRUE when this entry uses one of the show''s held mail-in spots (added by show staff). Server-set.';

CREATE OR REPLACE FUNCTION private.entries_mark_mail_in_spot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.mail_in_spot := OLD.mail_in_spot;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.moved_from_entry_id IS NOT NULL THEN
    SELECT e.mail_in_spot INTO NEW.mail_in_spot
    FROM public.entries e
    WHERE e.id = NEW.moved_from_entry_id;
  ELSIF auth.uid() IS NULL THEN
    NEW.mail_in_spot := COALESCE(NEW.mail_in_spot, false);
  ELSIF public.is_site_admin()
     OR public.is_show_secretary(NEW.show_id)
     OR public.is_show_club_admin(NEW.show_id) THEN
    NEW.mail_in_spot := COALESCE(NEW.mail_in_spot, true);
  ELSE
    NEW.mail_in_spot := false;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.entries_mark_mail_in_spot() FROM PUBLIC, anon, authenticated;

-- "zz": after the triggers that fill show_id.
DROP TRIGGER IF EXISTS trg_zz_entries_mail_in_spot ON public.entries;
CREATE TRIGGER trg_zz_entries_mail_in_spot
  BEFORE INSERT OR UPDATE OF mail_in_spot ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.entries_mark_mail_in_spot();

CREATE OR REPLACE FUNCTION public.get_judge_day_capacity_live(
  p_judge_id uuid,
  p_show_id uuid,
  p_date date,
  p_exclude_auth_user_id uuid DEFAULT NULL,
  p_count_holds boolean DEFAULT true
)
RETURNS TABLE (
  judge_id uuid,
  show_date date,
  capacity integer,
  confirmed_count integer,
  waitlist_count integer,
  mail_in_reserved integer,
  available_spots integer,
  class_ids uuid[]
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_capacity integer;
  v_override integer;
  v_show_capacity integer;
  v_confirmed integer;
  v_waitlist integer;
  v_reserved integer;
  v_mail_in_used integer;
  v_class_ids uuid[];
  v_mail_in_strategy text;
  v_mail_in_value integer;
  v_mail_in_auto_release boolean;
  v_mail_in_release_date date;
BEGIN
  SELECT COALESCE(ARRAY_AGG(DISTINCT ja.class_id), ARRAY[]::uuid[])
  INTO v_class_ids
  FROM public.judge_assignments ja
  JOIN public.classes c ON c.id = ja.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE ja.person_id = p_judge_id
    AND ja.show_id = p_show_id
    AND t.date = p_date
    AND ja.status = 'confirmed';

  SELECT
    s.default_judge_day_capacity,
    s.mail_in_strategy,
    s.mail_in_value,
    s.mail_in_auto_release,
    s.mail_in_release_date
  INTO
    v_show_capacity,
    v_mail_in_strategy,
    v_mail_in_value,
    v_mail_in_auto_release,
    v_mail_in_release_date
  FROM public.shows s
  WHERE s.id = p_show_id;

  SELECT MAX(ja.day_capacity_override)
  INTO v_override
  FROM public.judge_assignments ja
  JOIN public.classes c ON c.id = ja.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE ja.person_id = p_judge_id
    AND ja.show_id = p_show_id
    AND t.date = p_date
    AND ja.status = 'confirmed'
    AND ja.day_capacity_override IS NOT NULL;

  v_capacity := COALESCE(v_override, v_show_capacity, 125);

  v_reserved := 0;
  IF NOT (
    COALESCE(v_mail_in_auto_release, false)
    AND v_mail_in_release_date IS NOT NULL
    AND v_mail_in_release_date <= (now() AT TIME ZONE private.show_time_zone(p_show_id))::date
  ) THEN
    IF v_mail_in_strategy = 'fixed' THEN
      v_reserved := GREATEST(0, COALESCE(v_mail_in_value, 0));
    ELSIF v_mail_in_strategy = 'percentage' THEN
      v_reserved := GREATEST(0, FLOOR(v_capacity::numeric * COALESCE(v_mail_in_value, 0) / 100.0));
    END IF;
  END IF;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE e.mail_in_spot)
  INTO v_confirmed, v_mail_in_used
  FROM public.entries e
  WHERE e.class_id = ANY(v_class_ids)
    AND e.entry_status = ANY (public.spot_holding_entry_statuses())
    AND e.deleted_at IS NULL;

  -- MYK9-3803: each entry show staff added uses one of the held spots, so only
  -- what is left stays closed to online entry.
  v_reserved := GREATEST(0, v_reserved - v_mail_in_used);

  -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends.
  IF p_count_holds THEN
    v_confirmed := v_confirmed + public.held_spot_count(v_class_ids, p_exclude_auth_user_id);
  END IF;

  SELECT COUNT(*)
  INTO v_waitlist
  FROM public.waitlist_entries we
  WHERE we.class_id = ANY(v_class_ids)
    AND we.status = 'waiting';

  judge_id := p_judge_id;
  show_date := p_date;
  capacity := v_capacity;
  confirmed_count := v_confirmed;
  waitlist_count := v_waitlist;
  mail_in_reserved := v_reserved;
  available_spots := GREATEST(0, v_capacity - v_confirmed - v_reserved);
  class_ids := v_class_ids;

  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.get_judge_day_capacity_live(uuid, uuid, date, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_judge_day_capacity_live(uuid, uuid, date, uuid, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.promote_waitlist_entry_internal(
  p_waitlist_entry_id uuid,
  p_deadline_hours integer DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wl waitlist_entries%ROWTYPE;
  v_new_entry_id uuid;
  v_deadline_hours integer;
  v_class_limit integer;
  v_class_entry_count integer;
  v_show_id uuid;
  v_trial_id uuid;
  v_trial_date date;
  v_judge_id uuid;
  v_judge_capacity record;
  v_refills uuid;
  v_lock_show_id uuid;
  v_fee numeric;
  v_owner uuid;
  v_form uuid;
BEGIN
  -- MYK9-3355: the show's capacity lock comes FIRST, as in evaluate_entry_capacity (show, then
  -- class), so the show-total check below is serialized with every entry and every other offer
  -- in the show. The row's class never changes, so the show is read before any lock is held.
  SELECT t.show_id
  INTO v_lock_show_id
  FROM public.waitlist_entries we
  JOIN public.classes c ON c.id = we.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE we.id = p_waitlist_entry_id;
  IF v_lock_show_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('showcapacity:' || v_lock_show_id::text));
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_waitlist_entry_id::text));

  SELECT *
  INTO v_wl
  FROM waitlist_entries
  WHERE id = p_waitlist_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Waitlist entry not found';
  END IF;

  IF v_wl.status != 'waiting' THEN
    RAISE EXCEPTION 'Waitlist entry is not available for promotion';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_wl.class_id::text));

  SELECT c.max_entries, c.trial_id, t.show_id, t.date
  INTO v_class_limit, v_trial_id, v_show_id, v_trial_date
  FROM classes c
  JOIN trials t ON t.id = c.trial_id
  WHERE c.id = v_wl.class_id
  LIMIT 1;

  IF v_show_id IS NULL OR v_trial_id IS NULL THEN
    RAISE EXCEPTION 'Class/show not found for waitlist entry';
  END IF;

  IF COALESCE(v_class_limit, 0) > 0 THEN
    SELECT COUNT(*)
    INTO v_class_entry_count
    FROM entries e
    WHERE e.class_id = v_wl.class_id
      AND e.entry_status = ANY (public.spot_holding_entry_statuses())
      AND e.deleted_at IS NULL;

    -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends.
    v_class_entry_count := v_class_entry_count + public.held_spot_count(ARRAY[v_wl.class_id]);

    IF v_class_entry_count >= v_class_limit THEN
      RAISE EXCEPTION 'Class is full';
    END IF;
  END IF;

  -- MYK9-3355: a show at its total entry limit is full for every class, so the offer is refused
  -- with the class's own words: the entry draw and the automatic offer read 'Class is full' as
  -- "no seat now" and keep the row waiting. Counted under the show lock taken first above.
  IF public.show_entry_total_reached(v_show_id) THEN
    RAISE EXCEPTION 'Class is full';
  END IF;

  -- MYK9-3672: so is a trial at its own entry limit, in the same words for the same reason.
  IF public.trial_entry_total_reached(v_trial_id) THEN
    RAISE EXCEPTION 'Class is full';
  END IF;

  FOR v_judge_id IN
    SELECT DISTINCT ja.person_id
    FROM judge_assignments ja
    WHERE ja.class_id = v_wl.class_id
      AND ja.status = 'confirmed'
      AND ja.person_id IS NOT NULL
    ORDER BY ja.person_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtext('judgeday:' || v_judge_id::text || ':' || v_trial_date::text)
    );

    SELECT *
    INTO v_judge_capacity
    FROM public.get_judge_day_capacity(v_judge_id, v_show_id, v_trial_date)
    LIMIT 1;

    -- MYK9-3803: the held spots are for mailed entries, so a mailed offer may take one.
    IF COALESCE(
         CASE WHEN v_wl.joined_via = 'mail_in'
              THEN v_judge_capacity.capacity - v_judge_capacity.confirmed_count
              ELSE v_judge_capacity.available_spots
         END, 0) <= 0 THEN
      RAISE EXCEPTION 'Judge-day capacity is full';
    END IF;
  END LOOP;

  SELECT GREATEST(
    1,
    COALESCE(p_deadline_hours, s.waitlist_payment_deadline_hours, 48)
  )
  INTO v_deadline_hours
  FROM classes c
  JOIN trials t ON t.id = c.trial_id
  JOIN shows s ON s.id = t.show_id
  WHERE c.id = v_wl.class_id;

  IF v_deadline_hours IS NULL THEN
    RAISE EXCEPTION 'Class/show not found for waitlist entry';
  END IF;

  -- MYK9-3406: a mail-in offer is paid by a mailed check the secretary records on the entry
  -- form, so it is priced now (the one pricing rule, private.price_entry_fee, at the regular
  -- pre-entry price) and joins the dog owner's form for the show, the owner rule every desk
  -- entry follows (private.entries_attach_entry_form). A card offer is untouched: checkout
  -- prices it and the checkout sync gives it its form. A dog with no owner on record stays
  -- formless, as a desk entry does.
  IF v_wl.joined_via = 'mail_in' THEN
    SELECT priced.fee
      INTO v_fee
      FROM private.price_entry_fee(v_show_id, v_wl.class_id, false, false) priced;
    SELECT d.owner_id INTO v_owner FROM public.dogs d WHERE d.id = v_wl.dog_id;
    IF v_owner IS NOT NULL THEN
      v_form := private.entry_form_for(v_show_id, v_owner, 'pending', NULL);
    END IF;
  END IF;

  -- MYK9-2753: the offered entry carries the typed handler name, as a paid cart line's
  -- entry does (MYK9-2672): only a typed name, never one looked up from handler_id.
  -- MYK9-3406: priced here; it joins its form only after the offer row names it (below).
  INSERT INTO entries (dog_id, class_id, show_id, trial_id, entry_status, handler_id, handler,
                       entry_fee, mail_in_spot)
  VALUES (v_wl.dog_id, v_wl.class_id, v_show_id, v_trial_id, 'pending-payment', v_wl.handler_id,
          NULLIF(btrim(v_wl.handler_name), ''), v_fee,
          -- MYK9-3803: only a mailed wait-list row uses a held mail-in spot, whoever offers it.
          COALESCE(v_wl.joined_via = 'mail_in', false))
  RETURNING id INTO v_new_entry_id;

  -- MYK9-1988: the expired offer whose spot this one refills, under the class lock.
  v_refills := public.waitlist_offer_to_refill(v_wl.class_id, now());

  UPDATE waitlist_entries
  SET status = 'offered',
      promoted_entry_id = v_new_entry_id,
      offered_at = now(),
      offer_expires_at = now() + (v_deadline_hours || ' hours')::interval,
      updated_at = now()
  WHERE id = p_waitlist_entry_id;

  IF v_refills IS NOT NULL THEN
    UPDATE waitlist_entries
    SET refilled_by_offer_id = p_waitlist_entry_id,
        updated_at = now()
    WHERE id = v_refills;
  END IF;

  -- MYK9-3406: the mail-in entry joins the owner's form only now, after the offer row names
  -- it. Joining runs private.refresh_enrollment_money, which settles the entry from money the
  -- form already holds (owner decision 1 of MYK9-1961); trg_entries_accept_paid_mail_in_offer
  -- then finds this offer and accepts it, so an offer paid by held money never stays open.
  IF v_form IS NOT NULL THEN
    UPDATE entries
    SET registration_id = v_form,
        updated_at = now()
    WHERE id = v_new_entry_id;
  END IF;

  RETURN v_new_entry_id;
END;
$$;
REVOKE ALL ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_mail_in_waitlist_head(p_waitlist_entry_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wl public.waitlist_entries%ROWTYPE;
  v_show_id uuid;
  v_trial_id uuid;
  v_club_id uuid;
  v_trial_date date;
  v_class_limit integer;
  v_class_count integer;
  v_class_name text;
  v_dog_name text;
  v_judge_id uuid;
  v_available integer;
  v_recipient record;
  v_sent integer := 0;
  v_marker uuid;
BEGIN
  -- The same lock order as waitlist promotion: row, class, judge/day.
  PERFORM pg_advisory_xact_lock(hashtext(p_waitlist_entry_id::text));
  SELECT * INTO v_wl FROM public.waitlist_entries
  WHERE id = p_waitlist_entry_id FOR UPDATE;
  IF NOT FOUND OR v_wl.status IS DISTINCT FROM 'waiting'
     OR v_wl.joined_via IS DISTINCT FROM 'mail_in' THEN
    RETURN 'not_eligible';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_wl.class_id::text));
  SELECT t.show_id, t.id, s.club_id, t.date, c.max_entries,
         coalesce(nullif(btrim(c.name), ''), 'a class'),
         coalesce(nullif(btrim(d.call_name), ''), nullif(btrim(d.name), ''), 'The next dog')
  INTO v_show_id, v_trial_id, v_club_id, v_trial_date, v_class_limit, v_class_name, v_dog_name
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  LEFT JOIN public.dogs d ON d.id = v_wl.dog_id
  WHERE c.id = v_wl.class_id
    AND c.deleted_at IS NULL AND t.deleted_at IS NULL AND s.deleted_at IS NULL
    AND s.waitlist_auto_offer;

  IF NOT FOUND OR public.waitlist_class_trial_has_passed(v_wl.class_id) THEN
    RETURN 'not_eligible';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.waitlist_entries o
    WHERE o.class_id = v_wl.class_id AND o.status = 'offered'
  ) OR EXISTS (
    SELECT 1 FROM public.waitlist_entries earlier
    WHERE earlier.class_id = v_wl.class_id AND earlier.status = 'waiting'
      AND (earlier.position, earlier.id) < (v_wl.position, v_wl.id)
  ) THEN
    RETURN 'not_eligible';
  END IF;

  IF coalesce(v_class_limit, 0) > 0 THEN
    SELECT count(*) INTO v_class_count FROM public.entries e
    WHERE e.class_id = v_wl.class_id
      AND e.entry_status = ANY (public.spot_holding_entry_statuses())
      AND e.deleted_at IS NULL;
    v_class_count := v_class_count + public.held_spot_count(ARRAY[v_wl.class_id]);
    IF v_class_count >= v_class_limit THEN RETURN 'no_spot'; END IF;
  END IF;

  -- MYK9-3672: a full trial, or a full show, has no spot to offer; promotion would refuse it.
  IF public.trial_entry_total_reached(v_trial_id) OR public.show_entry_total_reached(v_show_id) THEN
    RETURN 'no_spot';
  END IF;

  FOR v_judge_id IN
    SELECT DISTINCT ja.person_id FROM public.judge_assignments ja
    WHERE ja.class_id = v_wl.class_id AND ja.status = 'confirmed'
      AND ja.person_id IS NOT NULL ORDER BY ja.person_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtext('judgeday:' || v_judge_id::text || ':' || v_trial_date::text)
    );
    -- MYK9-3803: a mailed dog may take a held spot, so count what is physically free.
    SELECT capacity - confirmed_count INTO v_available
    FROM public.get_judge_day_capacity(v_judge_id, v_show_id, v_trial_date) LIMIT 1;
    IF coalesce(v_available, 0) <= 0 THEN RETURN 'no_spot'; END IF;
  END LOOP;

  FOR v_recipient IN
    WITH staff AS (
      SELECT ur.auth_user_id, r.name AS role_name, min(ur.granted_at) AS granted_at
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE r.name IN ('secretary', 'club_admin')
        AND ur.club_id = v_club_id AND ur.show_id IS NULL AND ur.is_active
        AND (ur.expires_at IS NULL OR ur.expires_at > now())
        AND ur.auth_user_id IS NOT NULL
      GROUP BY ur.auth_user_id, r.name
    )
    SELECT staff.auth_user_id, min(staff.granted_at) AS granted_at FROM staff
    WHERE staff.role_name = 'secretary'
       OR NOT EXISTS (SELECT 1 FROM staff s2 WHERE s2.role_name = 'secretary')
    GROUP BY staff.auth_user_id
    ORDER BY min(staff.granted_at) NULLS LAST, staff.auth_user_id
  LOOP
    INSERT INTO private.waitlist_mail_in_head_notices (waitlist_entry_id, user_id)
    VALUES (p_waitlist_entry_id, v_recipient.auth_user_id)
    ON CONFLICT DO NOTHING RETURNING user_id INTO v_marker;
    IF v_marker IS NULL THEN CONTINUE; END IF;

    INSERT INTO public.notifications (user_id, type, message, deep_link_url)
    VALUES (
      v_recipient.auth_user_id,
      'waitlist_mail_in_head',
      format('A spot opened in %s. %s is next and joined by mail; offer it from the Waitlist tab.',
             v_class_name, v_dog_name),
      '/shows/' || v_show_id || '/entries?tab=waitlist'
    );
    v_sent := v_sent + 1;
    v_marker := NULL;
  END LOOP;

  IF v_sent > 0 THEN RETURN 'sent'; END IF;
  RETURN 'already_sent_or_no_recipient';
END;
$$;
REVOKE ALL ON FUNCTION public.notify_mail_in_waitlist_head(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_mail_in_waitlist_head(uuid) TO service_role;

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
    -- MYK9-2899: a cart or device that still holds a merged person's id as the handler is read
    -- as the record that person was merged into, BEFORE the handler, ownership and capacity
    -- checks below (and so before a waitlist row is written). public.person_live_id gives an id
    -- that was never merged back unchanged, and also leaves it unchanged for a caller who may not
    -- read the kept record, so no error message below names a record the caller cannot see.
    v_handler_person_id := public.person_live_id(NULLIF(v_entry->>'handler_id', '')::uuid);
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
      v_is_official,
      -- MYK9-2753: a line the full class waitlists keeps the typed handler name.
      v_handler_name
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
      run_order,
      mail_in_spot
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
      v_run_order,
      -- MYK9-3803: staff entering through the exhibitor flow is not adding a mail-in.
      v_submission_source <> 'self_service'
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
          NULLIF(btrim(p_payment->>'reference'), ''),
          -- MYK9-3140: the payment's own note (a club or group payment's batch reference).
          NULLIF(btrim(p_payment->>'note'), ''), p_submission_id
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

RESET lock_timeout;
