-- MYK9-2331 rework: an ended show must not take volunteer offers.
--
-- offer_to_volunteer (20261208023700) admitted any show whose status was published, upcoming
-- or in_progress. A show nobody had closed, whose last day had passed, still took offers and
-- left a misleading row for the secretary. The check now also requires the show's last day
-- (shows.end_date, a timestamptz holding the day at UTC midnight, derived from the trial dates) to be today or later in the SHOW's zone, using private.show_time_zone
-- (first trial's zone, default America/New_York), the same helper the entry window and the
-- waitlist rules use. The page makes the same decision with the same zone, so a button that
-- shows can be pressed. A show with no end date is not treated as over.
--
-- Only offer_to_volunteer changes. Taking an offer back stays open after the show ends: it
-- only removes the person's own row. EXECUTE grants are restated (CREATE OR REPLACE keeps
-- them, but a reader should not have to know that): anon none, authenticated yes.

BEGIN;

CREATE OR REPLACE FUNCTION public.offer_to_volunteer(p_show_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_person uuid;
  v_name text;
  v_phone text;
  v_id uuid;
BEGIN
  IF NOT (SELECT public.is_real_account()) THEN
    RAISE EXCEPTION 'Sign in to offer to volunteer.' USING ERRCODE = '42501';
  END IF;

  v_person := private.volunteer_offer_person_id();
  IF v_person IS NULL THEN
    RAISE EXCEPTION 'We could not find your profile. Open your account and try again.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.shows s
    WHERE s.id = p_show_id
      AND s.deleted_at IS NULL
      AND s.status IN ('published', 'upcoming', 'in_progress')
      -- The show's last day, in the show's own zone, has not passed (MYK9-2331 rework).
      AND (s.end_date IS NULL
           OR (s.end_date AT TIME ZONE 'UTC')::date
              >= (now() AT TIME ZONE private.show_time_zone(s.id))::date)
  ) THEN
    RAISE EXCEPTION 'This show is not taking volunteer offers.' USING ERRCODE = '42501';
  END IF;

  -- Already on the list (offered earlier, or added by the secretary): nothing to do.
  SELECT v.id INTO v_id
  FROM public.volunteers v
  WHERE v.show_id = p_show_id AND v.person_id = v_person
  ORDER BY v.self_offered DESC, v.created_at
  LIMIT 1;
  IF FOUND THEN
    RETURN v_id;
  END IF;

  SELECT COALESCE(NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email, 'Volunteer'),
         p.phone
    INTO v_name, v_phone
  FROM public.people p WHERE p.id = v_person;

  INSERT INTO public.volunteers (show_id, person_id, name, phone, self_offered)
  VALUES (p_show_id, v_person, v_name, v_phone, true)
  ON CONFLICT (show_id, person_id) WHERE self_offered AND person_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT v.id INTO v_id
    FROM public.volunteers v
    WHERE v.show_id = p_show_id AND v.person_id = v_person
    ORDER BY v.self_offered DESC
    LIMIT 1;
  END IF;

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.offer_to_volunteer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_to_volunteer(uuid) TO authenticated;

COMMIT;
