-- MYK9-3489: follow-up to MYK9-3435. Until myK9Show approves a club, its role, member and
-- officer lists may only name people the caller may write for, or people who asked to join.
--
-- One trigger on the three tables, so every RPC and direct write follows the same rule.

BEGIN;

CREATE OR REPLACE FUNCTION private.guard_unapproved_club_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_old jsonb;
  v_person_id uuid;
  v_club_id uuid;
BEGIN
  -- Migrations, service jobs and sign-up have no signed-in caller.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'user_roles' THEN
    -- Removing access is always allowed.
    IF (v_row->>'is_active')::boolean IS NOT TRUE
       OR (v_row->>'expires_at')::timestamptz <= now() THEN
      RETURN NEW;
    END IF;
    v_person_id := (v_row->>'user_id')::uuid;
    v_club_id := coalesce(
      (v_row->>'club_id')::uuid,
      (SELECT s.club_id FROM public.shows s WHERE s.id = (v_row->>'show_id')::uuid)
    );
  ELSE
    v_person_id := (v_row->>'person_id')::uuid;
    v_club_id := (v_row->>'club_id')::uuid;
  END IF;

  -- Editing a link that already names this person at this club adds no one. For a role,
  -- bringing an ended one back does.
  IF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    IF TG_TABLE_NAME = 'user_roles' THEN
      IF (v_old->>'is_active')::boolean IS TRUE
         AND coalesce((v_old->>'expires_at')::timestamptz > now(), true)
         AND v_old->>'user_id' IS NOT DISTINCT FROM v_row->>'user_id'
         AND v_old->>'club_id' IS NOT DISTINCT FROM v_row->>'club_id'
         AND v_old->>'show_id' IS NOT DISTINCT FROM v_row->>'show_id' THEN
        RETURN NEW;
      END IF;
    ELSIF v_old->>'person_id' IS NOT DISTINCT FROM v_row->>'person_id'
          AND v_old->>'club_id' IS NOT DISTINCT FROM v_row->>'club_id' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- A typed officer name links no one.
  IF v_person_id IS NULL
     OR v_club_id IS NULL
     OR private.club_is_approved(v_club_id)
     OR public.may_write_for_person(v_person_id) IS TRUE THEN
    RETURN NEW;
  END IF;

  -- The person asked this club for it. A roster request covers the roster and officer
  -- lists; a role needs a request for a role.
  IF EXISTS (
       SELECT 1 FROM public.role_requests rr
       WHERE rr.person_id = v_person_id
         AND rr.club_id = v_club_id
         AND rr.status IN ('pending', 'approved')
     )
     OR (
       TG_TABLE_NAME <> 'user_roles'
       AND EXISTS (
         SELECT 1 FROM public.club_membership_requests mr
         WHERE mr.person_id = v_person_id
           AND mr.club_id = v_club_id
           AND mr.status IN ('pending', 'approved')
       )
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'You can add other people once myK9Show approves your club.'
    USING ERRCODE = '42501';
END;
$$;

COMMENT ON FUNCTION private.guard_unapproved_club_link() IS
  'MYK9-3489: trigger. An unapproved club may only list people the caller may write for, or who asked.';

REVOKE ALL ON FUNCTION private.guard_unapproved_club_link() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_unapproved_club_link ON public.user_roles;
CREATE TRIGGER guard_unapproved_club_link
  BEFORE INSERT OR UPDATE OF user_id, club_id, show_id, is_active, expires_at ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION private.guard_unapproved_club_link();

DROP TRIGGER IF EXISTS guard_unapproved_club_link ON public.club_members;
CREATE TRIGGER guard_unapproved_club_link
  BEFORE INSERT OR UPDATE OF person_id, club_id ON public.club_members
  FOR EACH ROW EXECUTE FUNCTION private.guard_unapproved_club_link();

DROP TRIGGER IF EXISTS guard_unapproved_club_link ON public.club_officers;
CREATE TRIGGER guard_unapproved_club_link
  BEFORE INSERT OR UPDATE OF person_id, club_id ON public.club_officers
  FOR EACH ROW EXECUTE FUNCTION private.guard_unapproved_club_link();

COMMIT;
