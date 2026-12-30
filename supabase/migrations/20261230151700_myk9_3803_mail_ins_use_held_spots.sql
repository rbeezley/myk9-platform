-- =============================================================================
-- MYK9-3803: an entry show staff add uses one of the spots held for mail-ins.
--
-- get_judge_day_capacity_live held the full fixed or percentage number however
-- many mail-ins were already keyed, so online entry closed that many spots early.
--
-- entries.mail_in_spot records who added the entry. The trigger sets it:
--   added by the show's secretary, club admin or a site admin -> true;
--   added by anyone else                                      -> false;
--   a class move keeps the source entry's value;
--   a server write with no signed-in user keeps what it sent (else false).
-- A wait-list promotion sets it from waitlist_entries.joined_via.
-- Existing rows stay NULL and use no held spot (no show holds any, 2026-12-30).
--
-- No client SELECT grant: only SECURITY DEFINER readers use it. Both functions
-- are their 20261230051700 definitions with only the MYK9-3803 lines added.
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

    IF COALESCE(v_judge_capacity.available_spots, 0) <= 0 THEN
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

RESET lock_timeout;
