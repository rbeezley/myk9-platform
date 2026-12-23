-- MYK9-3437 (owner decision 2026-12-23): show staff change the name, phone or address only
-- of people who have no sign-in. A person with a sign-in corrects their own record, and
-- being named as a handler on an entry does not make anyone a person the show manages.
--
-- * can_manage_show_person(): the handler arm is gone; only a dog's owner or co-owner counts.
--   Copied from 20260524121000.
-- * person_edit_allowed(): every staff arm now needs auth_user_id IS NULL. Copied from
--   20261013143900. people_update, update_person_details(_versioned), can_edit_person()
--   and person_email_lock_facts() all read this one function.
-- * fill_entry_owner_address(): still fills blank address parts at the entry desk, but
--   only for an owner the caller may already see under people_select, decided once on the
--   locked row before anything is written or returned. Copied from 20261008213900.

BEGIN;

CREATE OR REPLACE FUNCTION public.can_manage_show_person(check_person_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.entries e
    JOIN public.dogs d ON d.id = e.dog_id
    WHERE e.deleted_at IS NULL
      AND e.show_id IS NOT NULL
      AND (d.owner_id = check_person_id OR d.co_owner_id = check_person_id)
      AND public.can_manage_show(e.show_id)
  );
$$;

-- Restates the applied grants.
REVOKE EXECUTE ON FUNCTION public.can_manage_show_person(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_show_person(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.person_edit_allowed(
  p_person_id uuid,
  p_auth_user_id uuid,
  p_created_by uuid,
  p_created_from_show_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    (p_auth_user_id IS NOT NULL AND p_auth_user_id = (SELECT auth.uid()))
    OR (SELECT public.is_site_admin())
    OR (
      p_auth_user_id IS NULL
      AND (
        public.can_manage_show_person(p_person_id)
        OR (
          p_created_from_show_id IS NOT NULL
          AND public.can_manage_show(p_created_from_show_id)
        )
        OR (
          p_created_by IS NOT NULL
          AND p_created_by = (SELECT auth.uid())
          AND EXISTS (
            SELECT 1
            FROM public.user_roles ur
            JOIN public.roles r ON r.id = ur.role_id
            WHERE ur.auth_user_id = (SELECT auth.uid())
              AND ur.is_active = true
              AND (ur.expires_at IS NULL OR ur.expires_at > now())
              AND r.name IN ('secretary', 'club_admin', 'site_admin', 'platform_admin')
          )
        )
      )
    );
$function$;

-- Restates the applied grants.
REVOKE EXECUTE ON FUNCTION public.person_edit_allowed(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.person_edit_allowed(uuid, uuid, uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fill_entry_owner_address(
  p_show_id uuid,
  p_dog_id uuid,
  p_street_address text,
  p_city text,
  p_state text,
  p_zip_code text
)
RETURNS TABLE (street_address text, city text, state text, zip_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owner_id uuid;
  v_street text := NULLIF(btrim(coalesce(p_street_address, '')), '');
  v_city   text := NULLIF(btrim(coalesce(p_city, '')), '');
  v_state  text := NULLIF(btrim(coalesce(p_state, '')), '');
  v_zip    text := NULLIF(btrim(coalesce(p_zip_code, '')), '');
BEGIN
  IF p_show_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.deleted_at IS NULL
     )
     OR NOT public.can_manage_show(p_show_id) THEN
    RAISE EXCEPTION 'Permission denied for show %', p_show_id USING ERRCODE = '42501';
  END IF;

  IF length(v_street) > 200 OR length(v_city) > 200 OR length(v_state) > 200
     OR length(v_zip) > 20 THEN
    RAISE EXCEPTION 'Address part too long' USING ERRCODE = '22023';
  END IF;

  SELECT d.owner_id INTO v_owner_id
  FROM public.dogs d
  JOIN public.people p ON p.id = d.owner_id AND p.deleted_at IS NULL
  WHERE d.id = p_dog_id
    AND d.deleted_at IS NULL;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'Dog % has no live owner on file', p_dog_id USING ERRCODE = '22023';
  END IF;

  -- The one access rule: the same arms as people_select. The lock holds a signup
  -- adoption off until the write below has happened.
  PERFORM 1
  FROM public.people p
  WHERE p.id = v_owner_id
    AND p.deleted_at IS NULL
    AND (
      p.auth_user_id = (SELECT auth.uid())
      OR public.can_read_dog_directory()
      OR (
        p.auth_user_id IS NULL
        AND p.created_by = (SELECT auth.uid())
        AND public.holds_staff_role()
      )
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Until your club is approved, you can add an address only for people you added.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.people p
  SET street_address = coalesce(NULLIF(btrim(p.street_address), ''), v_street, p.street_address),
      city = coalesce(NULLIF(btrim(p.city), ''), v_city, p.city),
      state = coalesce(NULLIF(btrim(p.state), ''), v_state, p.state),
      zip_code = coalesce(NULLIF(btrim(p.zip_code), ''), v_zip, p.zip_code)
  WHERE p.id = v_owner_id
    AND p.deleted_at IS NULL
    AND (
      (NULLIF(btrim(p.street_address), '') IS NULL AND v_street IS NOT NULL)
      OR (NULLIF(btrim(p.city), '') IS NULL AND v_city IS NOT NULL)
      OR (NULLIF(btrim(p.state), '') IS NULL AND v_state IS NOT NULL)
      OR (NULLIF(btrim(p.zip_code), '') IS NULL AND v_zip IS NOT NULL)
    );

  RETURN QUERY
  SELECT p.street_address, p.city, p.state, p.zip_code
  FROM public.people p
  WHERE p.id = v_owner_id;
END;
$$;

COMMENT ON FUNCTION public.fill_entry_owner_address(uuid, uuid, text, text, text, text) IS
  'MYK9-1010: a show manager (can_manage_show) fills only the BLANK street/city/state/ZIP of a live dog''s live owner, so an AKC entry can be taken without a prior entry. Never overwrites or clears a stored part; touches no other column.';

REVOKE ALL ON FUNCTION public.fill_entry_owner_address(uuid, uuid, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fill_entry_owner_address(uuid, uuid, text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.fill_entry_owner_address(uuid, uuid, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
