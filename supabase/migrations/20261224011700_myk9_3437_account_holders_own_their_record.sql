-- MYK9-3437 (owner decision 2026-12-23): show staff change the name, phone or address only
-- of people who have no sign-in. A person with a sign-in corrects their own record, and
-- being named as a handler on an entry does not make anyone a person the show manages.
--
-- * can_manage_show_person(): the handler arm is gone; only a dog's owner or co-owner counts.
--   Copied from 20260524121000.
-- * person_edit_allowed(): every staff arm now needs auth_user_id IS NULL. Copied from
--   20261013143900. people_update, update_person_details(_versioned), can_edit_person()
--   and person_email_lock_facts() all read this one function.
-- * The entry desk's address fill already asks may_write_for_person() (20261223215700), which
--   refuses an unapproved club another person's signed-in record, so it is not changed here.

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

NOTIFY pgrst, 'reload schema';

COMMIT;
