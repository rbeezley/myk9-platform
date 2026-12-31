-- MYK9-3855: the first real club's staff must not find load-test, demo and rehearsal
-- people, or their dogs, in the shared directory. Owner decision 2026-12-31. Nothing is
-- deleted. Site admins, the person themselves, test accounts, and staff of practice
-- clubs only (clubs.is_demo) read exactly what they read before.

BEGIN;

ALTER TABLE public.people
  ADD COLUMN IF NOT EXISTS is_test_account boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.people.is_test_account IS
  'MYK9-3855: automated-test, demo-seed or rehearsal record. Hidden from the directory '
  'for staff of real clubs. Set from the address on insert; app users cannot change it.';

-- The addresses only test tooling uses. A real person's address never matches.
CREATE OR REPLACE FUNCTION private.is_test_account_email(p_email text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    lower(btrim(p_email)) ~ '@(myk9t\.com|example\.invalid)$'
      OR lower(btrim(p_email)) ~ '^(demo-handler-[0-9]+|dana\.whitcomb)@example\.com$',
    false);
$$;

CREATE OR REPLACE FUNCTION private.people_mark_test_account()
RETURNS trigger
LANGUAGE plpgsql
-- DEFINER: inserting roles (service_role, auth admin) have no USAGE on private.
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- A signed-in caller never chooses the mark, directly or through a definer RPC.
  IF TG_OP = 'UPDATE' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.is_test_account := OLD.is_test_account;
    END IF;
  ELSIF auth.uid() IS NOT NULL THEN
    NEW.is_test_account := private.is_test_account_email(NEW.email);
  ELSE
    NEW.is_test_account := NEW.is_test_account OR private.is_test_account_email(NEW.email);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS people_mark_test_account ON public.people;
CREATE TRIGGER people_mark_test_account
  BEFORE INSERT OR UPDATE OF is_test_account ON public.people
  FOR EACH ROW EXECUTE FUNCTION private.people_mark_test_account();

-- One-off: rehearsal aliases that already exist, all made before launch. Not part of the
-- standing rule, because a real person may sign up with such an alias.
UPDATE public.people
SET is_test_account = true
WHERE NOT is_test_account
  AND (private.is_test_account_email(email)
       OR (lower(btrim(email)) ~ '\+myk9-[^@]*@' AND created_at < '2027-01-01'));

-- True when the caller's searches should skip test records: they hold a staff role on an
-- approved, live club that is not a practice club. Site admins and test accounts never.
CREATE OR REPLACE FUNCTION private.hides_test_accounts()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT public.is_site_admin()
     AND NOT EXISTS (
       SELECT 1 FROM public.people me
       WHERE me.auth_user_id = auth.uid() AND me.is_test_account
     )
     AND EXISTS (
       SELECT 1
       FROM public.user_roles ur
       JOIN public.roles r ON r.id = ur.role_id
       LEFT JOIN public.shows s ON s.id = ur.show_id
       JOIN public.clubs c ON c.id = coalesce(ur.club_id, s.club_id)
       WHERE ur.auth_user_id = auth.uid()
         AND r.name IN ('club_admin', 'secretary', 'trial_secretary')
         AND ur.is_active = true
         AND (ur.expires_at IS NULL OR ur.expires_at > now())
         AND c.deleted_at IS NULL
         AND c.authorized_at IS NOT NULL
         AND NOT coalesce(c.is_demo, false)
     );
$$;

-- For dogs_select: a dog follows its owner. Evaluated once per statement.
CREATE OR REPLACE FUNCTION private.test_account_person_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(array_agg(id), '{}') FROM public.people WHERE is_test_account;
$$;

REVOKE ALL ON FUNCTION private.is_test_account_email(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.people_mark_test_account() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.hides_test_accounts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.test_account_person_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_test_account_email(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.hides_test_accounts() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.test_account_person_ids() TO authenticated, service_role;

-- people_select as in 20261230232300, with the directory arm narrowed.
DROP POLICY IF EXISTS people_select ON public.people;
CREATE POLICY people_select ON public.people
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      auth_user_id = (SELECT auth.uid())
      OR (
        (SELECT public.can_read_dog_directory())
        AND (NOT is_test_account OR NOT (SELECT private.hides_test_accounts()))
      )
      OR (
        created_by = (SELECT auth.uid())
        AND (SELECT public.holds_staff_role())
        AND (auth_user_id IS NULL OR NOT private.person_sign_in_is_proven(auth_user_id))
      )
    )
  );

COMMENT ON POLICY people_select ON public.people IS
  'MYK9-93: TO authenticated — anon matches zero rows. anon holds a column-scoped '
  'SELECT grant (id, first_name, last_name, email) solely so PostgREST embeds on the '
  'public show pages resolve to null instead of 42501. Widening this policy to admit '
  'anon would expose judge email addresses — re-scope the grant first. MYK9-3411: the '
  'directory arm needs an approved club; staff always read back the people they created '
  'who have no proven sign-in (MYK9-3779). MYK9-3855: the directory arm skips test '
  'accounts for staff of real clubs.';

-- dogs_select as in 20261223165300, with the directory arm narrowed.
DROP POLICY IF EXISTS dogs_select ON public.dogs;
CREATE POLICY dogs_select ON public.dogs
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      owner_id      = (SELECT public.get_my_person_id())
      OR co_owner_id = (SELECT public.get_my_person_id())
      OR (
        (SELECT public.can_read_dog_directory())
        AND (
          NOT (SELECT private.hides_test_accounts())
          OR owner_id IS NULL
          OR NOT (owner_id = ANY ((SELECT private.test_account_person_ids())::uuid[]))
        )
      )
      OR id IN (SELECT public.get_my_handled_dog_ids())
      OR (
        created_by = (SELECT auth.uid())
        AND (SELECT public.holds_staff_role())
      )
    )
  );

COMMENT ON POLICY dogs_select ON public.dogs IS
  'MYK9-93: TO authenticated — anon matches zero rows. anon holds a column-scoped '
  'SELECT grant purely so PostgREST embeds (TV board, public show detail) return an '
  'empty embed instead of 42501; it conveys no data on its own. MYK9-3411: the directory '
  'arm needs an approved club; staff always read back the dogs they created. MYK9-3855: '
  'the directory arm skips test accounts'' dogs for staff of real clubs.';

NOTIFY pgrst, 'reload schema';

COMMIT;
