-- MYK9-2559 (PR B2): get_person_sign_in_status also returns auth.users.invited_at,
-- so the person page can tell an invitation nobody accepted (invited_at set,
-- email_confirmed_at null) from a self-signup that never confirmed
-- (email_confirmed_at null, no invited_at). admin-invite-user already uses that
-- rule; the read now exposes the same fact. Nothing else about the function
-- changes. Never selects a password, token, recovery or raw_*_meta_data column.
-- The result type changes, so the function is dropped and re-created in this one
-- transaction, and the ACL is stated again: a re-created function starts with the
-- default privileges, which here include anon and PUBLIC.

DROP FUNCTION public.get_person_sign_in_status(uuid);

CREATE FUNCTION public.get_person_sign_in_status(p_person_id uuid)
RETURNS TABLE (
  has_account boolean,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  account_status text,
  invited_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  -- is_site_admin() checks is_active and expires_at, keyed on auth.uid().
  IF NOT public.is_site_admin() THEN
    RAISE EXCEPTION 'Unauthorized: requires site_admin role' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.auth_user_id IS NOT NULL,
    u.email_confirmed_at,
    u.last_sign_in_at,
    p.status::text,
    u.invited_at
  FROM public.people p
  LEFT JOIN auth.users u ON u.id = p.auth_user_id
  WHERE p.id = p_person_id
    AND p.deleted_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.get_person_sign_in_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_person_sign_in_status(uuid) TO authenticated;

DO $$
DECLARE
  v_fn regprocedure := 'public.get_person_sign_in_status(uuid)'::regprocedure;
BEGIN
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                 WHERE p.oid = v_fn AND a.grantee = 0) THEN
    RAISE EXCEPTION 'get_person_sign_in_status is open to anon or PUBLIC';
  END IF;
  IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'get_person_sign_in_status is closed to authenticated';
  END IF;
END;
$$;
