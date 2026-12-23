-- MYK9-3438: require a judge assignment's show to match its class and trial.
--
-- 1. judge_assignments refuses a row whose class or trial is in another show, on insert and
--    on any change of show_id, class_id or trial_id.
-- 2. Every check that grants access by class also requires the assignment's show to be the
--    class's show: private.can_judge_score_show (ringside_update_entry and
--    ringside_complete_stale_class call it), public._ringside_judge_in_scope,
--    ringside_update_class, refresh_class_scoring_state_authorized,
--    private.entry_results_caller_context, get_show_class_hide_counts,
--    get_shows_class_hide_counts and get_own_entitlement_context.
--
-- A row with no show_id is left as it was: it names no show, so the class decides. The write
-- policies require a show_id the caller manages, so staff cannot store such a row.
--
-- 3. An entry refuses a class from another show, and a class or trial move cannot leave an entry or
--    assignment behind in another show. Writers and movers share one advisory lock, so neither can
--    check before the other commits.
-- 4. refresh_class_scoring_state_authorized also holds a judge passcode to that judge's classes.
--
-- Each function is re-created from its latest definition; only the authorization checks change.
-- CREATE OR REPLACE keeps the existing owners and grants.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.judge_assignments_require_same_show()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Shared with other writers, exclusive against a class or trial move until commit.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('myk9.show_scope_move', 0));

  IF NEW.show_id IS NOT NULL AND NEW.class_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
     WHERE c.id = NEW.class_id
       AND t.show_id = NEW.show_id
  ) THEN
    RAISE EXCEPTION 'A judge assignment''s class must belong to its show'
      USING errcode = '23514';
  END IF;

  IF NEW.show_id IS NOT NULL AND NEW.trial_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.trials t
     WHERE t.id = NEW.trial_id
       AND t.show_id = NEW.show_id
  ) THEN
    RAISE EXCEPTION 'A judge assignment''s trial must belong to its show'
      USING errcode = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.judge_assignments_require_same_show() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS judge_assignments_require_same_show ON public.judge_assignments;
CREATE TRIGGER judge_assignments_require_same_show
  BEFORE INSERT OR UPDATE OF show_id, class_id, trial_id ON public.judge_assignments
  FOR EACH ROW EXECUTE FUNCTION private.judge_assignments_require_same_show();

CREATE OR REPLACE FUNCTION private.can_judge_score_show(
  p_show_id uuid,
  p_class_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_person_id uuid;
BEGIN
  SELECT p.id INTO v_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
     AND p.deleted_at IS NULL
   LIMIT 1;

  IF v_person_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_class_id IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.judge_assignments ja
        JOIN public.classes c ON c.id = ja.class_id
        JOIN public.trials t ON t.id = c.trial_id AND t.show_id = coalesce(ja.show_id, t.show_id)
       WHERE ja.person_id = v_person_id
         AND t.show_id = p_show_id
         AND ja.class_id = p_class_id
         AND ja.status IN ('confirmed', 'invited')
    );
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.judge_assignments ja
      LEFT JOIN public.classes c ON c.id = ja.class_id
      LEFT JOIN public.trials t ON t.id = coalesce(c.trial_id, ja.trial_id)
     WHERE ja.person_id = v_person_id
       AND ja.status IN ('confirmed', 'invited')
       AND (t.show_id = p_show_id AND c.id IS NOT NULL OR ja.show_id = p_show_id)
       AND (ja.class_id IS NULL OR c.deleted_at IS NULL)
       AND (t.id IS NULL OR t.deleted_at IS NULL)
       AND (t.id IS NULL OR t.show_id = coalesce(ja.show_id, t.show_id))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public._ringside_judge_in_scope(p_class_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_person_id IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.judge_assignments ja
      JOIN public.people pe ON pe.id = ja.person_id
      JOIN public.classes c ON c.id = ja.class_id
      JOIN public.trials t ON t.id = c.trial_id AND t.show_id = coalesce(ja.show_id, t.show_id)
     WHERE ja.person_id = p_person_id
       AND ja.class_id = p_class_id
       AND ja.status IN ('confirmed', 'invited')
       AND pe.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.ringside_update_class(
  p_class_id uuid,
  p_fields jsonb,
  p_expected_version integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_club_id uuid;
  v_registry text;
  v_element text;
  v_level text;
  v_current_version integer;
  v_caller_person_id uuid;
  v_is_manager boolean;
  v_is_assigned_judge boolean;
  v_claim_kind text;
  v_claim_show_id text;
  v_claim_role text;
  v_claim_person_id uuid;
  v_has_judge_claim boolean;
  v_bad_key text;
  v_fields jsonb := coalesce(p_fields, '{}'::jsonb);
  v_time_keys constant text[] := ARRAY[
    'time_limit_seconds', 'time_limit_area2_seconds', 'time_limit_area3_seconds'];
  v_has_area boolean[] := ARRAY[false, false, false];
  v_area_secs integer[] := ARRAY[NULL, NULL, NULL]::integer[];
  v_cur_area_secs integer[];
  v_key text;
  v_i integer;
  v_has_time boolean;
  v_has_status boolean;
  v_has_start boolean;
  v_has_phase boolean;
  v_has_phase_time boolean;
  v_has_expected boolean;
  v_has_areas boolean;
  v_status text;
  v_start time;
  v_phase text;
  v_phase_time time;
  v_expected timestamptz;
  v_areas integer;
  v_cur_status text;
  v_cur_start time;
  v_cur_phase text;
  v_cur_phase_time time;
  v_cur_expected timestamptz;
  v_cur_areas integer;
  v_fixed integer;
  v_min integer;
  v_max integer;
  v_low integer;
  v_high integer;
  v_new_version integer;
BEGIN
  -- 1. Class context.
  SELECT tr.show_id, tr.registry_id, c.element, c.level, c.version
    INTO v_show_id, v_registry, v_element, v_level, v_current_version
    FROM public.classes c
    JOIN public.trials tr ON tr.id = c.trial_id
   WHERE c.id = p_class_id
     AND c.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class % not found', p_class_id USING errcode = 'P0002';
  END IF;

  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = v_show_id;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'Class % has no show/club context', p_class_id USING errcode = '42501';
  END IF;

  -- 2. Caller identity (NULL person for a passcode/anon session).
  SELECT p.id INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  -- 3. Authorization tiers (mirrors ringside_update_entry; no steward tier).
  v_is_manager :=
    public.is_site_admin()
    OR public.is_trial_secretary(v_club_id)
    OR public.is_club_admin(v_club_id);

  v_is_assigned_judge := public._ringside_judge_in_scope(p_class_id, v_caller_person_id);

  v_claim_kind := (SELECT auth.jwt()) -> 'app_metadata' ->> 'kind';
  v_claim_show_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'show_id'), '');
  v_claim_role := (SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_role';
  v_claim_person_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_person_id'), '')::uuid;
  v_has_judge_claim :=
    v_claim_kind = 'ringside_passcode'
    AND v_claim_show_id IS NOT NULL
    AND v_claim_show_id = v_show_id::text
    AND v_claim_role IN ('judge', 'admin');

  IF v_has_judge_claim
     AND NOT (v_is_manager OR v_is_assigned_judge)
     AND public.ringside_claim_generation_current() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Passcode has been regenerated; re-enter a new code'
      USING errcode = '42501';
  END IF;

  IF v_has_judge_claim AND v_claim_role = 'judge'
     AND NOT (v_is_manager OR v_is_assigned_judge)
     AND NOT public._ringside_judge_in_scope(p_class_id, v_claim_person_id) THEN
    PERFORM public._ringside_raise_class_out_of_scope(p_class_id);
  END IF;

  IF NOT (v_is_manager OR v_is_assigned_judge OR v_has_judge_claim) THEN
    RAISE EXCEPTION 'Not authorized to update class %', p_class_id USING errcode = '42501';
  END IF;

  -- 4. Allow-list: refuse anything else.
  SELECT k INTO v_bad_key
    FROM jsonb_object_keys(v_fields) AS k
   WHERE k NOT IN ('status', 'start_time', 'time_limit_seconds',
                   'time_limit_area2_seconds', 'time_limit_area3_seconds',
                   'ring_phase', 'ring_phase_time', 'revised_expected_start',
                   'num_areas')
   LIMIT 1;
  IF v_bad_key IS NOT NULL THEN
    RAISE EXCEPTION 'Field % cannot be set from ringside', v_bad_key USING errcode = '42501';
  END IF;
  FOR v_i IN 1..3 LOOP
    v_has_area[v_i] := v_fields ? v_time_keys[v_i];
  END LOOP;
  v_has_time := v_has_area[1] OR v_has_area[2] OR v_has_area[3];
  v_has_status := v_fields ? 'status';
  v_has_start := v_fields ? 'start_time';
  v_has_phase := v_fields ? 'ring_phase';
  v_has_phase_time := v_fields ? 'ring_phase_time';
  v_has_expected := v_fields ? 'revised_expected_start';
  v_has_areas := v_fields ? 'num_areas';
  IF NOT (v_has_time OR v_has_status OR v_has_start
          OR v_has_phase OR v_has_phase_time OR v_has_expected OR v_has_areas) THEN
    RAISE EXCEPTION 'Nothing to update' USING errcode = '22023';
  END IF;

  -- 5a. Status: only the values ringside sends.
  IF v_has_status THEN
    v_status := v_fields ->> 'status';
    IF v_status IS NULL OR v_status NOT IN ('upcoming', 'setup', 'in_progress', 'completed') THEN
      RAISE EXCEPTION 'Status % cannot be set from ringside', v_status USING errcode = '22023';
    END IF;
  END IF;

  -- 5b. Start time: HH:MM[:SS] or null.
  IF v_has_start THEN
    BEGIN
      v_start := (v_fields ->> 'start_time')::time;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'start_time must be a time of day' USING errcode = '22023';
    END;
  END IF;

  -- 5b2. Ring phase (MYK9-1513): null, or one of the three phases. The time is the
  -- briefing time or the "Break until" time, a time of day or null. A phase on a class
  -- that is not in progress is cleared by trg_classes_clear_ring_phase, not refused, so
  -- a queued write that replays after the server completed the class does not dead-letter.
  IF v_has_phase THEN
    IF jsonb_typeof(v_fields -> 'ring_phase') = 'null' THEN
      v_phase := NULL;
    ELSIF jsonb_typeof(v_fields -> 'ring_phase') = 'string'
          AND (v_fields ->> 'ring_phase') IN ('briefing', 'break', 'offline_scoring') THEN
      v_phase := v_fields ->> 'ring_phase';
    ELSE
      RAISE EXCEPTION 'ring_phase must be briefing, break, offline_scoring or null'
        USING errcode = '22023';
    END IF;
  END IF;

  IF v_has_phase_time THEN
    BEGIN
      v_phase_time := (v_fields ->> 'ring_phase_time')::time;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'ring_phase_time must be a time of day' USING errcode = '22023';
    END;
  END IF;

  -- 5b3. Expected start: the secretary's revised day-of expectation, an instant or null.
  IF v_has_expected THEN
    BEGIN
      v_expected := (v_fields ->> 'revised_expected_start')::timestamptz;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'revised_expected_start must be a timestamp' USING errcode = '22023';
    END;
  END IF;

  -- 5b4. Area count (MYK9-1625): the judge's choice of search areas, a whole number
  -- from 1 to 3 (the scoresheet carries at most three area times). Never cleared from
  -- ringside: an unset count is what makes the picker ask.
  IF v_has_areas THEN
    -- CASE, not OR: SQL does not promise to skip the cast for a non-number. The
    -- parentheses keep the CASE's own THEN from ending the IF condition.
    IF NOT (CASE WHEN jsonb_typeof(v_fields -> 'num_areas') = 'number'
                 THEN (v_fields ->> 'num_areas')::numeric IN (1, 2, 3)
                 ELSE false END) THEN
      RAISE EXCEPTION 'num_areas must be 1, 2 or 3' USING errcode = '22023';
    END IF;
    v_areas := (v_fields ->> 'num_areas')::numeric::integer;
  END IF;

  -- 5c. Max times, one per area, and the rule range. NULL clears an area's limit.
  FOR v_i IN 1..3 LOOP
    CONTINUE WHEN NOT v_has_area[v_i];
    v_key := v_time_keys[v_i];
    IF jsonb_typeof(v_fields -> v_key) = 'null' THEN
      v_area_secs[v_i] := NULL;
    ELSIF jsonb_typeof(v_fields -> v_key) = 'number' THEN
      -- Every caller, managers included: a real time, never 0 / negative / overflow.
      IF (v_fields ->> v_key)::numeric < 1 OR (v_fields ->> v_key)::numeric > 86400 THEN
        RAISE EXCEPTION 'Max time must be between 1 second and 24 hours' USING errcode = '22023';
      END IF;
      v_area_secs[v_i] := (v_fields ->> v_key)::numeric::integer;
    ELSE
      RAISE EXCEPTION '% must be a number or null', v_key USING errcode = '22023';
    END IF;
  END LOOP;

  -- The range binds judges and judge passcodes, per area. A manager is the
  -- authority on the class and is never range-checked on the direct path either,
  -- so a secretary's edit that happens to route here must not be refused at sync.
  IF v_has_time AND NOT v_is_manager THEN
    SELECT max(r.max_time_seconds_fixed), min(r.max_time_seconds_min), max(r.max_time_seconds_max)
      INTO v_fixed, v_min, v_max
      FROM public.sport_class_rules r
      JOIN public.sport_templates st ON st.id = r.sport_template_id
     WHERE st.organization = v_registry
       AND r.element = v_element
       AND r.level IS NOT DISTINCT FROM v_level;

    IF v_fixed IS NOT NULL THEN
      v_low := 1; v_high := v_fixed;
    ELSIF v_min IS NOT NULL AND v_max IS NOT NULL THEN
      v_low := v_min; v_high := v_max;
    ELSE
      v_low := 1; v_high := 900;
    END IF;

    FOR v_i IN 1..3 LOOP
      IF v_has_area[v_i] AND v_area_secs[v_i] IS NOT NULL
         AND (v_area_secs[v_i] < v_low OR v_area_secs[v_i] > v_high) THEN
        RAISE EXCEPTION 'Max time % s is outside the rule range %-% s', v_area_secs[v_i], v_low, v_high
          USING errcode = '22023';
      END IF;
    END LOOP;
  END IF;

  -- 6. OCC (nullable) and write. A replay whose write already landed (the
  -- response was lost and the offline queue resends it with the old version) is
  -- success, not a conflict: same rule as ringside_update_entry (MYK9-740).
  -- Lock the row and read its version WITH the values compared below, so the replay
  -- check, the version it returns and the write all see one consistent row. No
  -- back-off sleep follows (unlike the entry RPC's containment gate), so the lock
  -- is held only for this call.
  SELECT c.version,
         ARRAY[c.time_limit_seconds, c.time_limit_area2_seconds, c.time_limit_area3_seconds],
         c.status, c.start_time, c.ring_phase, c.ring_phase_time, c.revised_expected_start,
         c.num_areas
    INTO v_current_version, v_cur_area_secs, v_cur_status, v_cur_start,
         v_cur_phase, v_cur_phase_time, v_cur_expected, v_cur_areas
    FROM public.classes c WHERE c.id = p_class_id
     FOR UPDATE;

  IF p_expected_version IS NOT NULL AND p_expected_version <> v_current_version
     AND (NOT v_has_area[1] OR v_cur_area_secs[1] IS NOT DISTINCT FROM v_area_secs[1])
     AND (NOT v_has_area[2] OR v_cur_area_secs[2] IS NOT DISTINCT FROM v_area_secs[2])
     AND (NOT v_has_area[3] OR v_cur_area_secs[3] IS NOT DISTINCT FROM v_area_secs[3])
     AND (NOT v_has_status OR v_cur_status IS NOT DISTINCT FROM v_status)
     AND (NOT v_has_start OR v_cur_start IS NOT DISTINCT FROM v_start)
     AND (NOT v_has_phase OR v_cur_phase IS NOT DISTINCT FROM v_phase)
     AND (NOT v_has_phase_time OR v_cur_phase_time IS NOT DISTINCT FROM v_phase_time)
     AND (NOT v_has_expected OR v_cur_expected IS NOT DISTINCT FROM v_expected)
     AND (NOT v_has_areas OR v_cur_areas IS NOT DISTINCT FROM v_areas) THEN
    RETURN v_current_version;
  END IF;

  IF p_expected_version IS NOT NULL AND p_expected_version <> v_current_version THEN
    RAISE EXCEPTION 'Version conflict updating class % (expected %)', p_class_id, p_expected_version
      USING errcode = '40001', detail = v_current_version::text;
  END IF;

  UPDATE public.classes
     SET time_limit_seconds = CASE WHEN v_has_area[1] THEN v_area_secs[1] ELSE time_limit_seconds END,
         time_limit_area2_seconds =
           CASE WHEN v_has_area[2] THEN v_area_secs[2] ELSE time_limit_area2_seconds END,
         time_limit_area3_seconds =
           CASE WHEN v_has_area[3] THEN v_area_secs[3] ELSE time_limit_area3_seconds END,
         status = CASE WHEN v_has_status THEN v_status ELSE status END,
         start_time = CASE WHEN v_has_start THEN v_start ELSE start_time END,
         ring_phase = CASE WHEN v_has_phase THEN v_phase ELSE ring_phase END,
         -- The time belongs to briefing / break only: any other effective phase clears it
         -- rather than failing the CHECK.
         ring_phase_time = CASE
           WHEN COALESCE(CASE WHEN v_has_phase THEN v_phase ELSE ring_phase END, '')
                NOT IN ('briefing', 'break') THEN NULL
           WHEN v_has_phase_time THEN v_phase_time
           ELSE ring_phase_time
         END,
         revised_expected_start =
           CASE WHEN v_has_expected THEN v_expected ELSE revised_expected_start END,
         num_areas = CASE WHEN v_has_areas THEN v_areas ELSE num_areas END
   WHERE id = p_class_id
     AND (p_expected_version IS NULL OR version = p_expected_version)
  RETURNING version INTO v_new_version;

  IF NOT FOUND THEN
    -- Lost a race between the check above and the write. If an identical call
    -- landed in between, this replay already applied: success. Otherwise report
    -- the fresh version in DETAIL so the client rebases its OCC token.
    SELECT c.version,
           ARRAY[c.time_limit_seconds, c.time_limit_area2_seconds, c.time_limit_area3_seconds],
           c.status, c.start_time, c.ring_phase, c.ring_phase_time, c.revised_expected_start,
           c.num_areas
      INTO v_current_version, v_cur_area_secs, v_cur_status, v_cur_start,
           v_cur_phase, v_cur_phase_time, v_cur_expected, v_cur_areas
      FROM public.classes c WHERE c.id = p_class_id;
    IF (NOT v_has_area[1] OR v_cur_area_secs[1] IS NOT DISTINCT FROM v_area_secs[1])
       AND (NOT v_has_area[2] OR v_cur_area_secs[2] IS NOT DISTINCT FROM v_area_secs[2])
       AND (NOT v_has_area[3] OR v_cur_area_secs[3] IS NOT DISTINCT FROM v_area_secs[3])
       AND (NOT v_has_status OR v_cur_status IS NOT DISTINCT FROM v_status)
       AND (NOT v_has_start OR v_cur_start IS NOT DISTINCT FROM v_start)
       AND (NOT v_has_phase OR v_cur_phase IS NOT DISTINCT FROM v_phase)
       AND (NOT v_has_phase_time OR v_cur_phase_time IS NOT DISTINCT FROM v_phase_time)
       AND (NOT v_has_expected OR v_cur_expected IS NOT DISTINCT FROM v_expected)
       AND (NOT v_has_areas OR v_cur_areas IS NOT DISTINCT FROM v_areas) THEN
      RETURN v_current_version;
    END IF;
    RAISE EXCEPTION 'Version conflict updating class % (expected %)', p_class_id, p_expected_version
      USING errcode = '40001', detail = v_current_version::text;
  END IF;

  RETURN v_new_version;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_class_scoring_state_authorized(
  p_class_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_class_id uuid;
  v_club_id uuid;
  v_caller_person_id uuid;
  v_is_manager boolean;
  v_is_assigned_judge boolean;
  v_claim_kind text;
  v_claim_show_id text;
  v_claim_role text;
  v_claim_person_id uuid;
  v_has_judge_claim boolean;
BEGIN
  SELECT c.id, t.show_id, s.club_id
    INTO v_class_id, v_show_id, v_club_id
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    JOIN public.shows s ON s.id = t.show_id
   WHERE c.id = p_class_id;

  IF v_class_id IS NULL THEN
    RAISE EXCEPTION 'Class % not found', p_class_id
      USING errcode = 'P0002';
  END IF;

  IF v_show_id IS NULL OR v_club_id IS NULL THEN
    RAISE EXCEPTION 'Class % not found or missing show context', p_class_id
      USING errcode = '42501';
  END IF;

  SELECT p.id
    INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  v_is_manager :=
    public.is_site_admin()
    OR public.is_trial_secretary(v_club_id)
    OR public.is_club_admin(v_club_id);

  v_is_assigned_judge := public._ringside_judge_in_scope(v_class_id, v_caller_person_id);

  v_claim_kind := (SELECT auth.jwt()) -> 'app_metadata' ->> 'kind';
  v_claim_show_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'show_id'), '');
  v_claim_role := (SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_role';
  v_claim_person_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_person_id'), '')::uuid;
  v_has_judge_claim :=
    v_claim_kind = 'ringside_passcode'
    AND v_claim_show_id IS NOT NULL
    AND v_claim_show_id = v_show_id::text
    AND v_claim_role IN ('judge', 'admin');

  IF NOT (v_is_manager OR v_is_assigned_judge OR v_has_judge_claim) THEN
    RAISE EXCEPTION 'Not authorized to refresh scoring state for class %', p_class_id
      USING errcode = '42501';
  END IF;

  -- Generation revocation (J1.3): a judge claim triggers scoring-state refresh
  -- ONLY while its stamped generation is current. Gates the passcode-claim arm
  -- only — an account manager / assigned judge falls back to their own tier.
  IF v_has_judge_claim
     AND NOT (v_is_manager OR v_is_assigned_judge)
     AND public.ringside_claim_generation_current() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Passcode has been regenerated; re-enter a new code'
      USING errcode = '42501';
  END IF;

  -- A judge's passcode reaches only that judge's classes, as in ringside_update_class.
  IF v_has_judge_claim AND v_claim_role = 'judge'
     AND NOT (v_is_manager OR v_is_assigned_judge)
     AND NOT public._ringside_judge_in_scope(v_class_id, v_claim_person_id) THEN
    PERFORM public._ringside_raise_class_out_of_scope(v_class_id);
  END IF;

  PERFORM public.refresh_class_scoring_state(p_class_id);
END;
$$;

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

  -- NULL for a passcode/anonymous session, which has no person row.
  SELECT p.id INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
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

  -- NULL for a passcode/anonymous session, which has no person row.
  SELECT p.id INTO v_person_id FROM public.people p WHERE p.auth_user_id = v_uid LIMIT 1;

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

CREATE OR REPLACE FUNCTION public.get_own_entitlement_context()
RETURNS TABLE (
  evaluated_at timestamptz,
  paid_tier text,
  paid_expires_at timestamptz,
  grant_type text,
  grant_status text,
  grant_starts_at timestamptz,
  grant_ends_at timestamptz,
  scored_show_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
DECLARE
  v_person_id uuid;
  v_now timestamptz := now();
  v_grant public.subscription_entitlement_grants%ROWTYPE;
  v_status text;
  v_scored integer := 0;
  v_paid_tier text;
  v_paid_expires timestamptz;
BEGIN
  SELECT p.id INTO v_person_id
  FROM public.people p
  WHERE p.auth_user_id = auth.uid();

  IF v_person_id IS NULL THEN
    -- No linked person: return a single row of nulls with server time so the
    -- resolver still has evaluatedAt and can render free.
    RETURN QUERY SELECT v_now, NULL::text, NULL::timestamptz, NULL::text,
                        NULL::text, NULL::timestamptz, NULL::timestamptz, 0;
    RETURN;
  END IF;

  SELECT ep.subscription_tier, ep.subscription_expires_at
    INTO v_paid_tier, v_paid_expires
  FROM public.exhibitor_profiles ep
  WHERE ep.person_id = v_person_id;

  -- Prefer the currently-active grant; otherwise the most recently created row.
  SELECT g.* INTO v_grant
  FROM public.subscription_entitlement_grants g
  WHERE g.person_id = v_person_id
  ORDER BY
    (g.revoked_at IS NULL
       AND g.superseded_at IS NULL
       AND g.starts_at <= v_now
       AND g.ends_at > v_now) DESC,
    g.created_at DESC
  LIMIT 1;

  IF v_grant.id IS NOT NULL THEN
    IF v_grant.revoked_at IS NOT NULL THEN
      v_status := 'revoked';
    ELSIF v_grant.superseded_at IS NOT NULL THEN
      v_status := 'superseded';
    ELSIF v_grant.ends_at <= v_now THEN
      v_status := 'expired';
    ELSIF v_grant.starts_at > v_now THEN
      -- Future-dated grant (legal: a later non-overlapping gift). NOT yet
      -- premium; Slice 3B's resolver must treat 'scheduled' as non-premium.
      v_status := 'scheduled';
    ELSE
      v_status := 'active';
    END IF;
  END IF;

  SELECT count(DISTINCT e.show_id) INTO v_scored
  FROM public.entries e
  JOIN public.dogs d ON d.id = e.dog_id
  CROSS JOIN LATERAL public.resolve_class_result_visibility(e.class_id) AS vis
  WHERE (d.owner_id = v_person_id OR d.co_owner_id = v_person_id)
    AND e.is_scored = true
    AND e.result_status IN ('qualified', 'nq', 'absent', 'excused', 'disqualified', 'withdrawn')
    AND (
      vis.qualification_visible
      -- can_view_scores path of view_authenticated_entry_results: show manager
      -- or the class's assigned judge sees result_text before release.
      OR public.can_manage_show(e.show_id)
      OR public._ringside_judge_in_scope(e.class_id, v_person_id)
    );

  RETURN QUERY SELECT
    v_now,
    v_paid_tier,
    v_paid_expires,
    v_grant.grant_type,
    v_status,
    v_grant.starts_at,
    v_grant.ends_at,
    COALESCE(v_scored, 0);
END;
$$;

-- Restate each re-created public function's EXECUTE decision; these match the grants already in place.
REVOKE ALL ON FUNCTION public._ringside_judge_in_scope(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ringside_update_class(uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ringside_update_class(uuid, jsonb, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.refresh_class_scoring_state_authorized(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_class_scoring_state_authorized(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_show_class_hide_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_class_hide_counts(uuid) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.get_shows_class_hide_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_shows_class_hide_counts(uuid[]) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.get_own_entitlement_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_entitlement_context() TO authenticated;

-- An entry's class must be in the entry's show, so no check can be asked about one show and
-- answered from another. Only new class_id/show_id values are checked, and a row with no show_id
-- names no show: every staff and judge path is reached through one.
CREATE OR REPLACE FUNCTION private.entries_require_class_show()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('myk9.show_scope_move', 0));

  IF NOT EXISTS (
    SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
     WHERE c.id = NEW.class_id
       AND t.show_id = NEW.show_id
  ) THEN
    RAISE EXCEPTION 'An entry''s class must belong to its show'
      USING errcode = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.entries_require_class_show() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_03_entries_require_class_show ON public.entries;
CREATE TRIGGER trg_03_entries_require_class_show
  BEFORE INSERT OR UPDATE OF class_id, show_id ON public.entries
  FOR EACH ROW WHEN (NEW.class_id IS NOT NULL AND NEW.show_id IS NOT NULL)
  EXECUTE FUNCTION private.entries_require_class_show();

-- Nor can a move make a link across shows afterwards. As for volunteer rows (MYK9-2333), a class
-- or trial move is refused only when it would leave an entry or judge assignment in another show.
CREATE OR REPLACE FUNCTION private.classes_refuse_cross_show_scoring_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Waits for open entry and assignment writes; the check below then sees them.
  PERFORM pg_advisory_xact_lock(hashtextextended('myk9.show_scope_move', 0));

  IF EXISTS (
    SELECT 1 FROM public.entries e
      JOIN public.trials t ON t.id = NEW.trial_id
     WHERE e.class_id = NEW.id AND e.show_id <> t.show_id
  ) OR EXISTS (
    SELECT 1 FROM public.judge_assignments ja
      JOIN public.trials t ON t.id = NEW.trial_id
     WHERE ja.class_id = NEW.id AND ja.show_id <> t.show_id
  ) THEN
    RAISE EXCEPTION 'A class with entries or judges cannot move to another show'
      USING errcode = '23514';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.classes_refuse_cross_show_scoring_move() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_classes_refuse_cross_show_scoring_move ON public.classes;
CREATE TRIGGER trg_classes_refuse_cross_show_scoring_move
  AFTER UPDATE OF trial_id ON public.classes
  FOR EACH ROW WHEN (OLD.trial_id IS DISTINCT FROM NEW.trial_id)
  EXECUTE FUNCTION private.classes_refuse_cross_show_scoring_move();

CREATE OR REPLACE FUNCTION private.trials_refuse_cross_show_scoring_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Waits for open entry and assignment writes; the check below then sees them.
  PERFORM pg_advisory_xact_lock(hashtextextended('myk9.show_scope_move', 0));

  IF EXISTS (
    SELECT 1 FROM public.classes c
      JOIN public.entries e ON e.class_id = c.id
     WHERE c.trial_id = NEW.id AND e.show_id <> NEW.show_id
  ) OR EXISTS (
    SELECT 1 FROM public.judge_assignments ja
     WHERE ja.show_id <> NEW.show_id
       AND (ja.trial_id = NEW.id
            OR ja.class_id IN (SELECT c.id FROM public.classes c WHERE c.trial_id = NEW.id))
  ) THEN
    RAISE EXCEPTION 'A trial with entries or judges cannot move to another show'
      USING errcode = '23514';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.trials_refuse_cross_show_scoring_move() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_trials_refuse_cross_show_scoring_move ON public.trials;
CREATE TRIGGER trg_trials_refuse_cross_show_scoring_move
  AFTER UPDATE OF show_id ON public.trials
  FOR EACH ROW WHEN (OLD.show_id IS DISTINCT FROM NEW.show_id)
  EXECUTE FUNCTION private.trials_refuse_cross_show_scoring_move();

-- The guards only see new writes, so stop here if a link across shows is already stored.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trials t ON t.id = c.trial_id
     WHERE e.show_id <> t.show_id
  ) THEN
    RAISE EXCEPTION 'MYK9-3438: an entry names a class of another show; correct it first';
  END IF;
END;
$$;

COMMIT;
