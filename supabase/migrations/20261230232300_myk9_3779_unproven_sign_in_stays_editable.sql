-- MYK9-3779: a sign-up attaches to the person on file as soon as the account is created,
-- before the email is confirmed, and MYK9-3437 closes a record with a sign-in to show
-- staff. So a sign-up nobody confirmed locked the secretary out of a person they could edit
-- before. The attach stays where it is (invite, reset, delete, merge and restore depend on
-- it); the two rules below now ask whether the sign-in is PROVEN instead of whether one
-- exists.
--
-- Proven: the email is confirmed, or the account has signed in at least once.
--
-- * person_edit_allowed(): the staff arms apply while the sign-in is unproven. Copied from
--   20261224011700. people_update, update_person_details(_versioned), can_edit_person()
--   and person_email_lock_facts() all read this one function.
-- * people_select: the staff creator's read-back arm, for the same people. Copied from
--   20261223165300. Without it a club that is not approved yet could not open them.
--
-- The email stays locked for staff while any account is attached (MYK9-710, MYK9-136).

BEGIN;

-- SECURITY DEFINER because it reads auth.users. In `private`, which PostgREST does not
-- expose, so it cannot be called to ask about an account.
CREATE OR REPLACE FUNCTION private.person_sign_in_is_proven(p_auth_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = p_auth_user_id
      AND (u.email_confirmed_at IS NOT NULL OR u.last_sign_in_at IS NOT NULL)
  );
$function$;

COMMENT ON FUNCTION private.person_sign_in_is_proven(uuid) IS
  'MYK9-3779: true once the account behind a person has confirmed its email or signed in.';

REVOKE ALL ON FUNCTION private.person_sign_in_is_proven(uuid) FROM PUBLIC, anon;
-- people_select evaluates it as the querying role.
GRANT EXECUTE ON FUNCTION private.person_sign_in_is_proven(uuid) TO authenticated, service_role;

-- person_edit_allowed() is callable through the API with any arguments. This answers true
-- only when all four are the stored row's, so it says nothing about an account the caller
-- pairs with something else.
CREATE OR REPLACE FUNCTION private.person_row_sign_in_is_unproven(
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
  SELECT EXISTS (
    SELECT 1
    FROM public.people p
    WHERE p.id = p_person_id
      AND p.auth_user_id = p_auth_user_id
      AND p.created_by IS NOT DISTINCT FROM p_created_by
      AND p.created_from_show_id IS NOT DISTINCT FROM p_created_from_show_id
      AND NOT private.person_sign_in_is_proven(p.auth_user_id)
  );
$function$;

-- Only person_edit_allowed(), which runs as the owner, calls it.
REVOKE ALL ON FUNCTION private.person_row_sign_in_is_unproven(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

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
      (
        p_auth_user_id IS NULL
        OR private.person_row_sign_in_is_unproven(
          p_person_id, p_auth_user_id, p_created_by, p_created_from_show_id
        )
      )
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

DROP POLICY IF EXISTS people_select ON public.people;
CREATE POLICY people_select ON public.people
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      auth_user_id = (SELECT auth.uid())
      OR (SELECT public.can_read_dog_directory())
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
  'who have no proven sign-in (MYK9-3779).';

NOTIFY pgrst, 'reload schema';

COMMIT;
