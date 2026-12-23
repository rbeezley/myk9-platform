-- MYK9-3411: the shared people/dog directory opens only once myK9Show has approved the club.
--
-- Problem: `request_new_club()` (MYK9-2046) makes anyone who signs up and adds a club its
-- club admin AND secretary at once, before a site admin approves the club
-- (`clubs.authorized_at`). `can_read_dog_directory()` (20260927174500, MYK9-854) only asked
-- whether the caller holds such a role, anywhere, so a brand-new signup could read every
-- person's name, email, phone and address and every dog with its owner.
--
-- Owner decision (Richard, 2026-12-23, decision card "Only after approval"): a role on an
-- unapproved club does not open the directory. The new secretary can still add people and
-- dogs; searching existing ones opens once the club is approved.
--
-- What changes:
--
-- 1. `can_read_dog_directory()` is true for a site admin, or for an active club_admin /
--    secretary / trial_secretary role (club-wide or show-scoped, as before) whose club is
--    live and approved (`deleted_at IS NULL AND authorized_at IS NOT NULL`). A show-scoped
--    row is judged by its show's club. A role with no club at all no longer counts (none
--    exist on the live database, checked 2026-12-23). A club whose approval is revoked
--    closes the directory again for its staff.
--    The function keeps its name, signature, SECURITY DEFINER, STABLE, empty search_path
--    and grants (CREATE OR REPLACE keeps the ACL; restated below anyway). It no longer
--    calls `is_show_manager()` / `is_any_secretary()`; both are untouched, and every other
--    caller of `is_show_manager()` keeps its meaning.
--
--    Callers that follow automatically: dogs_select, people_select, person_live_id(),
--    submit_entries' handler check (20261209204300), person merge's late writes
--    (20261209011700), dog_registrations_select (EXISTS over dogs, invoker RLS) and
--    achievements_select (EXISTS over dogs, invoker RLS: its own is_show_manager() arm
--    sits inside that EXISTS, so it can only see dogs dogs_select already shows).
--
-- 2. While the directory is closed, a staff member can still read back the people and dogs
--    she typed in herself, so "add a person, then pick them" keeps working before approval:
--      people_select gains: unlinked (auth_user_id IS NULL) AND created_by = me AND I hold a
--        staff role. A person who later signs up and claims the row leaves this arm.
--      dogs_select gains:   created_by = me AND I hold a staff role.
--    `created_by` is stamped from auth.uid() by trg_00_creation_attribution_insert and
--    cannot be supplied by the client. The staff-role test is the same one the edit rules
--    already use for created_by (person_edit_allowed / dog_edit_allowed, MYK9-1134), held
--    in a new uncorrelated helper so each policy evaluates it once per statement.
--
-- Not changed here: judge_certifications_select still uses is_show_manager() (judge
-- qualifications, no contact details); create_dog_with_registrations still lets any
-- club admin/secretary attach a registration to an existing dog it matches by number
-- (returns an id only). Both are noted on MYK9-3411.

BEGIN;

CREATE OR REPLACE FUNCTION public.can_read_dog_directory()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT public.is_site_admin()
      OR EXISTS (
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
      );
$$;

COMMENT ON FUNCTION public.can_read_dog_directory() IS
  'MYK9-854 / MYK9-3411: gate for the shared dog/person directory a secretary needs to key in '
  'a mail-in entry (dogs_select, people_select, person_live_id). Site admin, or an active '
  'club_admin/secretary/trial_secretary role (any granularity) on a live club myK9Show has '
  'approved (authorized_at set). A role on an unapproved club does not open it (owner '
  'decision 2026-12-23). Do not reuse for a club- or show-scoped decision.';

REVOKE ALL ON FUNCTION public.can_read_dog_directory() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_dog_directory() FROM anon;
GRANT EXECUTE ON FUNCTION public.can_read_dog_directory() TO authenticated;

-- The staff-role test person_edit_allowed()/dog_edit_allowed() apply to their created_by
-- arm, as one uncorrelated helper so a policy can hoist it into an InitPlan.
CREATE OR REPLACE FUNCTION public.holds_staff_role()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.auth_user_id = auth.uid()
      AND ur.is_active = true
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
      AND r.name IN ('secretary', 'club_admin', 'site_admin', 'platform_admin')
  );
$$;

COMMENT ON FUNCTION public.holds_staff_role() IS
  'MYK9-3411: true while the caller holds an active secretary, club_admin, site_admin or '
  'platform_admin role, on any club, approved or not. Only for the "rows I created" read-back '
  'arms of people_select/dogs_select, matching the created_by arm of person_edit_allowed / '
  'dog_edit_allowed. Never a directory or club/show permission check.';

REVOKE ALL ON FUNCTION public.holds_staff_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.holds_staff_role() FROM anon;
GRANT EXECUTE ON FUNCTION public.holds_staff_role() TO authenticated;

-- dogs_select: the four arms of 20260927174500, plus the created_by read-back arm.
DROP POLICY IF EXISTS dogs_select ON public.dogs;
CREATE POLICY dogs_select ON public.dogs
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      owner_id      = (SELECT public.get_my_person_id())
      OR co_owner_id = (SELECT public.get_my_person_id())
      OR (SELECT public.can_read_dog_directory())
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
  'arm needs an approved club; staff always read back the dogs they created.';

-- people_select: the two arms of 20260927174500, plus the created_by read-back arm for
-- people nobody has claimed yet.
DROP POLICY IF EXISTS people_select ON public.people;
CREATE POLICY people_select ON public.people
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      auth_user_id = (SELECT auth.uid())
      OR (SELECT public.can_read_dog_directory())
      OR (
        auth_user_id IS NULL
        AND created_by = (SELECT auth.uid())
        AND (SELECT public.holds_staff_role())
      )
    )
  );

COMMENT ON POLICY people_select ON public.people IS
  'MYK9-93: TO authenticated — anon matches zero rows. anon holds a column-scoped '
  'SELECT grant (id, first_name, last_name, email) solely so PostgREST embeds on the '
  'public show pages resolve to null instead of 42501. Widening this policy to admit '
  'anon would expose judge email addresses — re-scope the grant first. MYK9-3411: the '
  'directory arm needs an approved club; staff always read back unclaimed people they created.';

NOTIFY pgrst, 'reload schema';

COMMIT;
