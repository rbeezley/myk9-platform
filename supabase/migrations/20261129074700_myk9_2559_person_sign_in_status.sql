-- MYK9-2559: a site admin reads one person's sign-in status (has an account,
-- email confirmed on, last sign-in) so the person page can say why she cannot
-- sign in. One person per call, not a column on get_admin_user_list, so the
-- list's return type and ACL stay untouched. Read-only, never selects a
-- password, token or recovery column. people.id is never auth.uid(): the
-- auth.users row is joined through people.auth_user_id.

CREATE OR REPLACE FUNCTION public.get_person_sign_in_status(p_person_id uuid)
RETURNS TABLE (
  has_account boolean,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  account_status text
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

  IF NOT EXISTS (
    SELECT 1
      FROM public.people cp
      JOIN public.user_roles ur ON ur.user_id = cp.id
      JOIN public.roles rl ON rl.id = ur.role_id
     WHERE cp.auth_user_id = v_caller
       AND cp.deleted_at IS NULL
       AND rl.name = 'site_admin'
       AND ur.is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Unauthorized: requires site_admin role' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.auth_user_id IS NOT NULL,
    u.email_confirmed_at,
    u.last_sign_in_at,
    p.status::text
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
