-- MYK9-3764: a club's right to edit a dog ends.
--
-- The three staff arms of dog_edit_allowed() (dog entered in a show the caller manages,
-- dog created from such a show, dog the caller created) had no end date, so a club kept
-- editing a dog long after its show, including after the owner had their own sign-in.
--
-- The rule now depends on whether the dog's owner or co-owner has a sign-in account:
--   * no account: unchanged. Nobody else can correct a mail-in dog (MYK9-1127).
--   * account:    a show arm lasts until 30 days after that show's last day, and the
--                 creator arm lasts 30 days from the day the dog was added.
-- The show arms compare UTC dates with one day of slack (31, not 30): US evenings are
-- already tomorrow in UTC, and a plain date test costs nothing per entry.
--
-- The end date applies to the row being edited (the policy's USING), not to the row being
-- written (WITH CHECK): staff who may still correct a mail-in dog can hand it to an owner
-- with an account, and their edit right ends with that handoff if nothing else keeps it.
-- Owner, co-owner and site admins are unaffected. can_edit_dog() and the
-- dog_registrations update/delete policies follow, because they ask the same function.
--
-- The creator arm needs the dog's created_at, which was writable by anyone who could
-- edit the dog, so it is now held: never in the future on insert, fixed on update.
--
-- Behavioral test: supabase/tests/dogs_update_secretary_created_dogs_test.sql

BEGIN;

CREATE OR REPLACE FUNCTION private.dogs_guard_created_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  -- service_role, cron, seed and SECURITY DEFINER writes keep what they supply.
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- least() ignores NULL, so a missing value becomes now(). An earlier device time
    -- (a dog added offline) is kept.
    NEW.created_at := least(NEW.created_at, now());
  ELSE
    -- Keep, never refuse: a queued offline edit must still land.
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.dogs_guard_created_at() FROM PUBLIC, anon, authenticated;

-- Dates stored before the triggers existed: a future one would restart the window on the day
-- it arrived. Cleared, so it reads as expired (production has none).
UPDATE public.dogs SET created_at = NULL WHERE created_at > now();

DROP TRIGGER IF EXISTS trg_00_guard_created_at_insert ON public.dogs;
CREATE TRIGGER trg_00_guard_created_at_insert
  BEFORE INSERT ON public.dogs
  FOR EACH ROW
  EXECUTE FUNCTION private.dogs_guard_created_at();

DROP TRIGGER IF EXISTS trg_00_guard_created_at_update ON public.dogs;
CREATE TRIGGER trg_00_guard_created_at_update
  BEFORE UPDATE OF created_at ON public.dogs
  FOR EACH ROW
  WHEN (OLD.created_at IS DISTINCT FROM NEW.created_at)
  EXECUTE FUNCTION private.dogs_guard_created_at();

CREATE OR REPLACE FUNCTION public.dog_edit_allowed(
  p_dog_id uuid,
  p_owner_id uuid,
  p_co_owner_id uuid,
  p_created_by uuid,
  p_created_from_show_id uuid,
  p_created_at timestamptz,
  p_apply_end_date boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH dog AS (
    SELECT p_apply_end_date AND public.dog_has_account_holder(p_owner_id, p_co_owner_id) AS ends
  )
  SELECT
    (p_owner_id IS NOT NULL AND p_owner_id = (SELECT public.get_my_person_id()))
    OR (p_co_owner_id IS NOT NULL AND p_co_owner_id = (SELECT public.get_my_person_id()))
    OR (SELECT public.is_site_admin())
    -- Entered in a show the caller manages.
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.shows s ON s.id = e.show_id
      WHERE e.dog_id = p_dog_id
        AND e.deleted_at IS NULL
        AND (NOT (SELECT ends FROM dog)
          OR (s.end_date AT TIME ZONE 'UTC')::date >= current_date - 31)
        AND public.can_manage_show(s.id)
    )
    -- Added from a show the caller manages.
    OR EXISTS (
      SELECT 1
      FROM public.shows s
      WHERE s.id = p_created_from_show_id
        AND (NOT (SELECT ends FROM dog)
          OR (s.end_date AT TIME ZONE 'UTC')::date >= current_date - 31)
        AND public.can_manage_show(s.id)
    )
    -- Added by the caller, who still holds a staff role.
    OR (
      p_created_by IS NOT NULL
      AND p_created_by = (SELECT auth.uid())
      -- A missing or future created_at (the column allows both) counts as expired; a NULL
      -- answer would read to the app as "not asked yet", which it treats as editable.
      AND (
        NOT (SELECT ends FROM dog)
        OR coalesce(p_created_at BETWEEN now() - interval '30 days' AND now(), false)
      )
      AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.auth_user_id = (SELECT auth.uid())
          AND ur.is_active = true
          AND (ur.expires_at IS NULL OR ur.expires_at > now())
          AND r.name IN ('secretary', 'club_admin', 'site_admin', 'platform_admin')
      )
    );
$function$;

REVOKE EXECUTE ON FUNCTION public.dog_edit_allowed(uuid, uuid, uuid, uuid, uuid, timestamptz, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dog_edit_allowed(uuid, uuid, uuid, uuid, uuid, timestamptz, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_edit_dog(p_dog_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT public.dog_edit_allowed(d.id, d.owner_id, d.co_owner_id, d.created_by, d.created_from_show_id, d.created_at, true)
  FROM public.dogs d
  WHERE d.id = p_dog_id;
$function$;

REVOKE EXECUTE ON FUNCTION public.can_edit_dog(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_dog(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_change_dog_owner(p_dog_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  -- coalesce: a row is always a true/false answer. NULL means only "no such dog here yet".
  SELECT coalesce(
    public.dog_edit_allowed(d.id, d.owner_id, d.co_owner_id, d.created_by, d.created_from_show_id, d.created_at, true)
    AND (
      NOT public.dog_has_account_holder(d.owner_id, d.co_owner_id)
      OR (SELECT public.get_my_person_id()) IN (d.owner_id, d.co_owner_id)
      OR (SELECT public.is_site_admin())
    ),
    false
  )
  FROM public.dogs d
  WHERE d.id = p_dog_id;
$function$;

REVOKE EXECUTE ON FUNCTION public.can_change_dog_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_change_dog_owner(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "dogs_update" ON public.dogs;
CREATE POLICY "dogs_update" ON public.dogs
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.dog_edit_allowed(dogs.id, dogs.owner_id, dogs.co_owner_id, dogs.created_by, dogs.created_from_show_id, dogs.created_at, true))
  )
  WITH CHECK (
    (SELECT public.dog_edit_allowed(dogs.id, dogs.owner_id, dogs.co_owner_id, dogs.created_by, dogs.created_from_show_id, dogs.created_at, false))
  );

DROP FUNCTION public.dog_edit_allowed(uuid, uuid, uuid, uuid, uuid);
-- Its only caller was the function just dropped.
DROP FUNCTION public.can_manage_show_dog(uuid);

NOTIFY pgrst, 'reload schema';

COMMIT;
