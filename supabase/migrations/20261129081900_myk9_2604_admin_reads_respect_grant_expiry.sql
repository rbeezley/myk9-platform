-- MYK9-2604: get_admin_user_list checked `user_roles.is_active` but not
-- `expires_at`, so an active but EXPIRED site_admin grant still listed every
-- person. The gate is now public.is_site_admin() (migration 156), which checks
-- is_active and expires_at on auth.uid().
--
-- Body copied from the live definition (20261104174100 + STABLE from
-- 20261128041700). Changes: (1) the site_admin gate; (2) the roster's role
-- aggregation skips expired grants, matching is_site_admin(); (3) search_path
-- is now '' (SA-027 "convert when next edited") with every reference
-- qualified. Signature, return type, STABLE and SECURITY DEFINER are unchanged,
-- and the ACL is restated so it stays as is.
--
-- Audit (latest definition of every SECURITY DEFINER function in
-- supabase/migrations that inlines a 'site_admin' role name without
-- expires_at): get_admin_user_list is the only one.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_admin_user_list(show_deleted BOOLEAN DEFAULT FALSE)
RETURNS TABLE (
  id UUID,
  first_name TEXT,
  last_name TEXT,
  email TEXT,
  phone TEXT,
  status TEXT,
  roles TEXT[],
  profile_image TEXT,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  last_sign_in_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller_id UUID;
  caller_person_id UUID;
  is_admin BOOLEAN := FALSE;
BEGIN
  -- Get the calling user's auth ID
  caller_id := auth.uid();
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Find the caller's person record
  SELECT p.id INTO caller_person_id
  FROM public.people p
  WHERE p.auth_user_id = caller_id;

  IF caller_person_id IS NULL THEN
    RAISE EXCEPTION 'Person record not found';
  END IF;

  -- Check if caller is an active, unexpired site_admin (is_site_admin() checks
  -- is_active and expires_at on auth.uid()).
  is_admin := public.is_site_admin();

  IF NOT is_admin THEN
    RAISE EXCEPTION 'Unauthorized: requires site_admin role';
  END IF;

  -- Return user list with roles aggregated from user_roles
  RETURN QUERY
  SELECT
    p.id,
    p.first_name,
    p.last_name,
    p.email,
    p.phone,
    p.status,
    COALESCE(
      (SELECT array_agg(rl.name ORDER BY rl.name)
       FROM public.user_roles ur
       JOIN public.roles rl ON rl.id = ur.role_id
       WHERE ur.user_id = p.id
         AND ur.is_active = TRUE
         AND (ur.expires_at IS NULL OR ur.expires_at > pg_catalog.now())),
      '{}'::TEXT[]
    ) AS roles,
    p.profile_image,
    p.deleted_at,
    p.deleted_by,
    p.created_at,
    p.updated_at,
    au.last_sign_in_at
  FROM public.people p
  LEFT JOIN auth.users au ON au.id = p.auth_user_id
  WHERE (show_deleted OR p.deleted_at IS NULL)
  ORDER BY p.last_name, p.first_name, p.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_user_list(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_user_list(boolean) TO authenticated, service_role;

-- Prove it: still STABLE, same search_path, grants closed to anon/PUBLIC.
DO $$
DECLARE
  v_fn regprocedure := 'public.get_admin_user_list(boolean)'::regprocedure;
BEGIN
  IF (SELECT provolatile FROM pg_catalog.pg_proc WHERE oid = v_fn) <> 's' THEN
    RAISE EXCEPTION 'MYK9-2604: get_admin_user_list is not STABLE';
  END IF;
  IF (SELECT proconfig FROM pg_catalog.pg_proc WHERE oid = v_fn)
     IS DISTINCT FROM ARRAY['search_path=""']::text[] THEN
    RAISE EXCEPTION 'MYK9-2604: get_admin_user_list search_path is not empty';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = v_fn) THEN
    RAISE EXCEPTION 'MYK9-2604: get_admin_user_list is not SECURITY DEFINER';
  END IF;
  IF pg_catalog.has_function_privilege('anon', v_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_fn, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'MYK9-2604: get_admin_user_list grants are wrong';
  END IF;
END;
$$;

COMMIT;
