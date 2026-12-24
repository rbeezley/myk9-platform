-- MYK9-3480: the results context and the two hide-count readers resolve only a live person,
-- as the scoring checks do. Bodies and grants are otherwise those of 20261223204300.

CREATE OR REPLACE FUNCTION private.entry_results_caller_context()
RETURNS TABLE (
  auth_user_id uuid,
  person_id uuid,
  is_site_admin boolean,
  has_manager_role boolean,
  managed_club_ids uuid[],
  managed_show_ids uuid[],
  assigned_class_ids uuid[],
  steward_show_ids uuid[],
  steward_club_ids uuid[],
  claim_kind text,
  claim_show_id text,
  claim_role text,
  claim_generation_current boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH caller_identity AS MATERIALIZED (
    SELECT
      auth.uid() AS auth_user_id,
      (
        SELECT p.id
        FROM public.people p
        WHERE p.auth_user_id = auth.uid()
          AND p.deleted_at IS NULL
        LIMIT 1
      ) AS person_id,
      auth.jwt() AS jwt
  ),
  role_context AS MATERIALIZED (
    SELECT
      COALESCE(bool_or(r.name = 'site_admin'), false) AS is_site_admin,
      COALESCE(
        bool_or(
          r.name = 'club_admin'
          OR (
            r.name IN ('secretary', 'trial_secretary')
            AND ur.show_id IS NULL
          )
        ),
        false
      ) AS has_manager_role,
      COALESCE(array_agg(DISTINCT ur.club_id) FILTER (
        WHERE (
          r.name = 'club_admin'
          OR (
            r.name IN ('secretary', 'trial_secretary')
            AND ur.show_id IS NULL
            AND ur.club_id IS NOT NULL
          )
        )
      ), ARRAY[]::uuid[]) AS managed_club_ids,
      -- steward_show_ids stays populated: MYK9-114 pins show-scoped stewards as
      -- equals of club-scoped ones, and a ring assignment is not paperwork.
      COALESCE(array_agg(DISTINCT ur.show_id) FILTER (
        WHERE r.name = 'steward'
          AND ur.show_id IS NOT NULL
      ), ARRAY[]::uuid[]) AS steward_show_ids,
      COALESCE(array_agg(DISTINCT ur.club_id) FILTER (
        WHERE r.name = 'steward'
          AND ur.show_id IS NULL
          AND ur.club_id IS NOT NULL
      ), ARRAY[]::uuid[]) AS steward_club_ids
    FROM caller_identity ci
    LEFT JOIN public.user_roles ur
      ON ur.auth_user_id = ci.auth_user_id
     AND ur.is_active
     AND (ur.expires_at IS NULL OR ur.expires_at > now())
    LEFT JOIN public.roles r ON r.id = ur.role_id
  ),
  judge_context AS MATERIALIZED (
    SELECT COALESCE(array_agg(DISTINCT ja.class_id) FILTER (
      WHERE t.id IS NOT NULL
    ), ARRAY[]::uuid[]) AS assigned_class_ids
    FROM caller_identity ci
    LEFT JOIN public.judge_assignments ja
      ON ja.person_id = ci.person_id
     AND ja.status IN ('confirmed', 'invited')
    LEFT JOIN public.classes c ON c.id = ja.class_id
    LEFT JOIN public.trials t ON t.id = c.trial_id AND t.show_id = coalesce(ja.show_id, t.show_id)
  )
  SELECT
    ci.auth_user_id,
    ci.person_id,
    rc.is_site_admin,
    rc.has_manager_role,
    rc.managed_club_ids,
    -- Show-scoped grants no longer exist. Kept in the signature because the view reads
    -- these columns; always empty because nothing may grant through them.
    ARRAY[]::uuid[] AS managed_show_ids,
    jc.assigned_class_ids,
    rc.steward_show_ids,
    rc.steward_club_ids,
    ci.jwt -> 'app_metadata' ->> 'kind' AS claim_kind,
    nullif(ci.jwt -> 'app_metadata' ->> 'show_id', '') AS claim_show_id,
    ci.jwt -> 'app_metadata' ->> 'ringside_role' AS claim_role,
    public.ringside_claim_generation_current() AS claim_generation_current
  FROM caller_identity ci
  CROSS JOIN role_context rc
  CROSS JOIN judge_context jc;
END;
$$;
CREATE OR REPLACE FUNCTION public.get_show_class_hide_counts(p_show_id uuid)
RETURNS TABLE(class_id uuid, num_hides integer)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_club_id               uuid;
  v_caller_person_id      uuid;
  v_is_manager            boolean;
  v_is_steward            boolean;
  v_claim_kind            text;
  v_claim_show_id         text;
  v_claim_role            text;
  v_has_passcode_official boolean;
BEGIN
  IF p_show_id IS NULL THEN
    RAISE EXCEPTION 'p_show_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = p_show_id;
  IF v_club_id IS NULL THEN
    RETURN;  -- unknown show: empty, not an error, so existence is not disclosed
  END IF;

  -- NULL for a passcode/anonymous session, which has no person row, and for a deleted person.
  SELECT p.id INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
     AND p.deleted_at IS NULL
   LIMIT 1;

  v_is_manager :=
    public.is_site_admin()
    OR public.is_trial_secretary(v_club_id)
    OR public.is_club_admin(v_club_id);

  -- Both scopes, same reason as the passcode reader above (MYK9-114).
  v_is_steward := EXISTS (
    SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
     WHERE ur.auth_user_id = (SELECT auth.uid())
       AND r.name = 'steward'
       AND ur.is_active
       AND (ur.expires_at IS NULL OR ur.expires_at > now())
       AND (
         ur.show_id = p_show_id
         OR (ur.show_id IS NULL AND ur.club_id = v_club_id)
       )
  );

  v_claim_kind    := (SELECT auth.jwt()) -> 'app_metadata' ->> 'kind';
  v_claim_show_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'show_id'), '');
  v_claim_role    := (SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_role';

  v_has_passcode_official :=
    v_claim_kind = 'ringside_passcode'
    AND v_claim_show_id IS NOT NULL
    AND v_claim_show_id = p_show_id::text
    AND v_claim_role IN ('judge', 'admin', 'steward')
    AND public.ringside_claim_generation_current() IS NOT DISTINCT FROM true;

  RETURN QUERY
  SELECT c.id, c.num_hides
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
   WHERE t.show_id = p_show_id
     AND c.deleted_at IS NULL
     AND (
       v_is_manager
       OR v_is_steward
       OR v_has_passcode_official
       -- An account-holding judge sees only the classes assigned to them.
       OR (
         v_caller_person_id IS NOT NULL
         AND EXISTS (
           SELECT 1
             FROM public.judge_assignments ja
            WHERE ja.person_id = v_caller_person_id
              AND ja.class_id = c.id
              AND coalesce(ja.show_id, t.show_id) = t.show_id
              AND ja.status IN ('confirmed', 'invited')
         )
       )
     );
END;
$function$;
CREATE OR REPLACE FUNCTION public.get_shows_class_hide_counts(p_show_ids uuid[])
RETURNS TABLE(show_id uuid, class_id uuid, num_hides integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_uid       uuid := auth.uid();
  v_person_id uuid;
  v_claim     jsonb := auth.jwt() -> 'app_metadata';
  v_claim_show text;
BEGIN
  IF coalesce(cardinality(p_show_ids), 0) > 200 THEN
    RAISE EXCEPTION 'get_shows_class_hide_counts: at most 200 show ids per call (got %)',
      cardinality(p_show_ids)
      USING ERRCODE = '22023';
  END IF;

  -- NULL for a passcode/anonymous session, which has no person row, and for a deleted person.
  SELECT p.id INTO v_person_id FROM public.people p WHERE p.auth_user_id = v_uid AND p.deleted_at IS NULL LIMIT 1;

  -- The show a current judge/admin/steward passcode session is for, else NULL.
  IF v_claim ->> 'kind' = 'ringside_passcode'
     AND v_claim ->> 'ringside_role' IN ('judge', 'admin', 'steward')
     AND public.ringside_claim_generation_current() IS NOT DISTINCT FROM true
  THEN
    v_claim_show := nullif(v_claim ->> 'show_id', '');
  END IF;

  RETURN QUERY
  WITH asked AS MATERIALIZED (
    SELECT s.id, s.club_id
      FROM (SELECT DISTINCT u.id FROM unnest(p_show_ids) AS u(id) WHERE u.id IS NOT NULL) AS ids
      JOIN public.shows s ON s.id = ids.id
     WHERE s.club_id IS NOT NULL
  ),
  -- the role helpers run once per club, not once per show
  managed AS MATERIALIZED (
    SELECT k.club_id,
           (k.club_id IS NOT NULL AND public.is_trial_secretary(k.club_id))
             OR (k.club_id IS NOT NULL AND public.is_club_admin(k.club_id)) AS manages
      FROM (SELECT DISTINCT a.club_id FROM asked a) AS k
  ),
  gate AS MATERIALIZED (
    SELECT a.id AS show_id,
           (
             (SELECT public.is_site_admin())
             OR m.manages
             OR EXISTS (
               SELECT 1
                 FROM public.user_roles ur
                 JOIN public.roles r ON r.id = ur.role_id
                WHERE ur.auth_user_id = v_uid
                  AND r.name = 'steward'
                  AND ur.is_active
                  AND (ur.expires_at IS NULL OR ur.expires_at > now())
                  AND (ur.show_id = a.id OR (ur.show_id IS NULL AND ur.club_id = a.club_id))
             )
             OR coalesce(a.id::text = v_claim_show, false)
           ) AS all_classes
      FROM asked a
      JOIN managed m ON m.club_id = a.club_id
  )
  SELECT g.show_id, c.id, c.num_hides
    FROM gate g
    JOIN public.trials t ON t.show_id = g.show_id
    JOIN public.classes c ON c.trial_id = t.id
   WHERE c.deleted_at IS NULL
     AND (
       g.all_classes
       -- An account-holding judge sees only the classes assigned to them.
       OR (
         v_person_id IS NOT NULL
         AND EXISTS (
           SELECT 1
             FROM public.judge_assignments ja
            WHERE ja.person_id = v_person_id
              AND ja.class_id = c.id
              AND coalesce(ja.show_id, t.show_id) = t.show_id
              AND ja.status IN ('confirmed', 'invited')
         )
       )
     );
END;
$$;
REVOKE ALL ON FUNCTION public.get_show_class_hide_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_class_hide_counts(uuid) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.get_shows_class_hide_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_shows_class_hide_counts(uuid[]) TO anon, authenticated;

-- A delete or restore changes what this account may read, so it moves the same access epoch a
-- role change does (20261029192700) and the incremental read picks it up. The function reads
-- only auth_user_id, which both tables carry.
DROP TRIGGER IF EXISTS trg_people_deleted_touch_access_epoch ON public.people;
CREATE TRIGGER trg_people_deleted_touch_access_epoch
  AFTER UPDATE OF deleted_at ON public.people
  FOR EACH ROW
  WHEN (OLD.deleted_at IS DISTINCT FROM NEW.deleted_at)
  EXECUTE FUNCTION private.touch_user_access_epoch();
