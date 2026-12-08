-- MYK9-2331: a signed-in person can offer to volunteer at a show, and take the offer back.
--
-- Today a volunteer row exists only because the secretary typed one (volunteers_manage_*
-- policies, can_manage_show). Stewards are often club members with no dog entered, so the
-- public show page gets a "Volunteer at this show" button instead.
--
-- Shape:
--   * volunteers.self_offered marks a row the person created themself (the secretary's own
--     rows stay false). The secretary sees it on the volunteer list.
--   * Three SECURITY DEFINER RPCs are the ONLY self-service write path. volunteers' own
--     policies are unchanged, so a person still cannot insert, update or delete a volunteers
--     row directly; the RPCs resolve the caller's people row from auth.uid() themselves
--     (people.id is never auth.uid()) and never take a person id from the client.
--   * An offer gives no job and no ringside access: it is a volunteers row and nothing else.
--   * Offering twice never makes two rows: a row for (show, person) that already exists
--     (the secretary may have added them) is returned as is, and a partial unique index on
--     self-offered rows closes the concurrent double-tap.
--   * Taking the offer back removes only a self-offered row with no jobs. A row the
--     secretary added, or one she has already given jobs, is hers: the call refuses and the
--     person is told to ask her. Deleting it would silently cascade her assignments away.
--
-- Anon: none of the three is callable by anon (REVOKE ALL FROM PUBLIC, anon; GRANT to
-- authenticated); each also requires is_real_account(), so an anonymous ringside session,
-- which holds the authenticated role, is refused.
--
-- Live state checked 2026-12-08: volunteers held 0 rows; authenticated holds arwd on the
-- table, anon nothing. No new table, so no new table grants.

BEGIN;

ALTER TABLE public.volunteers
  ADD COLUMN IF NOT EXISTS self_offered boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.volunteers.self_offered IS
  'True when the person offered themself from the public show page (offer_to_volunteer). False for rows the secretary added. MYK9-2331.';

CREATE UNIQUE INDEX IF NOT EXISTS volunteers_one_self_offer_per_show_person
  ON public.volunteers (show_id, person_id)
  WHERE self_offered AND person_id IS NOT NULL;

-- Offerable shows are the ones anon can already see on the public page and that are not over.
CREATE OR REPLACE FUNCTION private.volunteer_offer_person_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT p.id
  FROM public.people p
  WHERE p.auth_user_id = (SELECT auth.uid())
    AND p.deleted_at IS NULL
  ORDER BY p.created_at
  LIMIT 1;
$fn$;

REVOKE ALL ON FUNCTION private.volunteer_offer_person_id() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.volunteer_offer_status(p_show_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_person uuid;
  v_self boolean;
BEGIN
  IF NOT (SELECT public.is_real_account()) THEN
    RETURN 'none';
  END IF;
  v_person := private.volunteer_offer_person_id();
  IF v_person IS NULL THEN
    RETURN 'none';
  END IF;
  SELECT v.self_offered INTO v_self
  FROM public.volunteers v
  WHERE v.show_id = p_show_id AND v.person_id = v_person
  ORDER BY v.self_offered DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN 'none';
  END IF;
  -- 'offered': the person offered and can take it back. 'listed': the secretary added them.
  RETURN CASE WHEN v_self THEN 'offered' ELSE 'listed' END;
END;
$fn$;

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

CREATE OR REPLACE FUNCTION public.withdraw_volunteer_offer(p_show_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_person uuid;
  v_id uuid;
BEGIN
  IF NOT (SELECT public.is_real_account()) THEN
    RAISE EXCEPTION 'Sign in to change your offer.' USING ERRCODE = '42501';
  END IF;

  v_person := private.volunteer_offer_person_id();
  IF v_person IS NULL THEN
    RETURN false;
  END IF;

  SELECT v.id INTO v_id
  FROM public.volunteers v
  WHERE v.show_id = p_show_id AND v.person_id = v_person AND v.self_offered
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF EXISTS (SELECT 1 FROM public.volunteer_class_assignments a WHERE a.volunteer_id = v_id)
     OR EXISTS (SELECT 1 FROM public.volunteer_general_assignments g WHERE g.volunteer_id = v_id) THEN
    RAISE EXCEPTION 'The secretary has already given you a job at this show. Ask them to take you off the list.'
      USING ERRCODE = '23514', HINT = 'volunteer_offer_has_jobs';
  END IF;

  DELETE FROM public.volunteers WHERE id = v_id;
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION public.volunteer_offer_status(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.offer_to_volunteer(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.withdraw_volunteer_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.volunteer_offer_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.offer_to_volunteer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_volunteer_offer(uuid) TO authenticated;

COMMIT;
