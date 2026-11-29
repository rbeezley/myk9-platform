-- MYK9-2604: get_admin_user_list gates on public.is_site_admin(), so an active
-- site_admin grant lists people, an EXPIRED one is refused, and a non-admin is
-- refused. All fixtures roll back.

BEGIN;

INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000002604', 'Active', 'Admin2604',
   '00000000-0000-0000-0000-000000002614'),
  ('00000000-0000-0000-0000-000000002605', 'Expired', 'Admin2604',
   '00000000-0000-0000-0000-000000002615'),
  ('00000000-0000-0000-0000-000000002606', 'Plain', 'Person2604',
   '00000000-0000-0000-0000-000000002616');

INSERT INTO public.user_roles (user_id, role_id, is_active, expires_at, auth_user_id)
SELECT '00000000-0000-0000-0000-000000002604', id, true, NULL,
       '00000000-0000-0000-0000-000000002614'
FROM public.roles WHERE name = 'site_admin';

-- The plain person holds an expired judge grant and an unexpired exhibitor one.
INSERT INTO public.user_roles (user_id, role_id, is_active, expires_at)
SELECT '00000000-0000-0000-0000-000000002606', id, true, clock_timestamp() - interval '1 day'
FROM public.roles WHERE name = 'judge';

INSERT INTO public.user_roles (user_id, role_id, is_active, expires_at)
SELECT '00000000-0000-0000-0000-000000002606', id, true, clock_timestamp() + interval '1 day'
FROM public.roles WHERE name = 'exhibitor';

INSERT INTO public.user_roles (user_id, role_id, is_active, expires_at, auth_user_id)
SELECT '00000000-0000-0000-0000-000000002605', id, true,
       clock_timestamp() - interval '1 day',
       '00000000-0000-0000-0000-000000002615'
FROM public.roles WHERE name = 'site_admin';

SET LOCAL ROLE authenticated;

-- Active site admin succeeds.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002614', true);

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.get_admin_user_list(false) l
  WHERE l.id IN (
    '00000000-0000-0000-0000-000000002604',
    '00000000-0000-0000-0000-000000002605',
    '00000000-0000-0000-0000-000000002606'
  );
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'FAIL active site admin saw % of 3 fixture people', v_count;
  END IF;
  RAISE NOTICE 'PASS active site admin lists people';
END;
$$;

-- The roster hides an expired role and keeps an unexpired one.
DO $$
DECLARE
  v_roles text[];
BEGIN
  SELECT l.roles INTO v_roles
  FROM public.get_admin_user_list(false) l
  WHERE l.id = '00000000-0000-0000-0000-000000002606';
  IF v_roles IS DISTINCT FROM ARRAY['exhibitor']::text[] THEN
    RAISE EXCEPTION 'FAIL roster roles for person with expired judge grant: %', v_roles;
  END IF;
  RAISE NOTICE 'PASS expired role is not listed on the roster';
END;
$$;

-- Active but expired site_admin grant is refused.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002615', true);

DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.get_admin_user_list(false);
    RAISE EXCEPTION 'FAIL expired site_admin grant listed people';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Unauthorized: requires site_admin role' THEN
      RAISE EXCEPTION 'FAIL expired grant refused with wrong error: %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS expired site_admin grant is refused';
  END;
END;
$$;

-- Non-admin is refused.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002616', true);

DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.get_admin_user_list(false);
    RAISE EXCEPTION 'FAIL non-admin listed people';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Unauthorized: requires site_admin role' THEN
      RAISE EXCEPTION 'FAIL non-admin refused with wrong error: %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS non-admin is refused';
  END;
END;
$$;

ROLLBACK;
