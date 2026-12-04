-- MYK9-2402 (PR2b): the show-day problems a device reports.
--
-- Plan: docs/plan-operator-phone-alerts.md (proposed shape 3, "Details settled in review").
-- Owner decisions 2026-11-28: a score stuck on an online device for 10 minutes, and a
-- short download, are reported by one RPC. Push only; sign-in failures are out.
-- Owner decision 2026-12-03 (PR #4787 convergence stop, option 1): one page per incident per
-- show day. The client reports once per incident per app session with no retries.
--
-- public.report_show_day_problem(p_kind, p_show_id):
--   * authenticated only (a ringside passcode session is an authenticated anonymous-user
--     JWT and counts); anon is revoked, and a missing auth.uid() is refused too.
--   * p_kind is 'score_stuck' or 'short_download'.
--   * score_stuck needs p_show_id and a role at that show. short_download with a show needs
--     the role; with a NULL show any signed-in caller may report a platform-level row.
--   * the alert is keyed by kind, show and the show-local day (the show's primary-trial
--     timezone; a platform-level report, which has no show, uses America/New_York, the
--     platform default). The first report for a key inserts one urgent operator_alerts row,
--     and the existing insert trigger (trg_notify_operator_page) pages it; this function never
--     posts to page-operator itself. Any later report for that key, while the row is open or
--     after the owner resolved it, returns 'already_open' and pages nobody. The next
--     show-local day is a new key and pages again.
--   * no per-caller limit: the key alone bounds the pages, whoever calls and with however
--     many identities, to one per kind and show (or platform) per day.
--   * race-safe: a unique index on the key (resolved or not) turns a concurrent second
--     insert into a no-op, and a no-op insert fires no AFTER INSERT trigger.
-- Returns 'reported' or 'already_open'.
--
-- The role check is the same set of people who can score at the show: a site admin, a
-- secretary or club admin of the show's club, a show official (steward), a judge who can score
-- at the show (private.can_judge_score_show, the predicate ringside_update_entry also calls: an
-- assignment to a class of the show or one naming the show; a deleted class or trial authorizes
-- nobody), or a ringside passcode session
-- minted for this show.

BEGIN;

-- One row per key for this source, open or resolved: the dedupe that makes a resolved alert
-- stay quiet for the rest of the show-local day. The general partial index
-- (source, dedupe_key) WHERE resolved_at IS NULL stays as it is for every other source.
CREATE UNIQUE INDEX operator_alerts_show_day_problem_key_idx
  ON public.operator_alerts (dedupe_key)
  WHERE source = 'report_show_day_problem';

-- The one judge predicate (owner decision 2026-12-04, PR #4787 restructure): can the caller, as a
-- judge, score at this show (or, with p_class_id, in this class)? ringside_update_entry and
-- caller_has_show_role both call it, so there is no hand-copied permission check.
--   * the caller is resolved from auth.uid() to a person (never people.id = auth.uid()); no person,
--     no judge. The argument is not a person, so the helper cannot be used to probe someone else.
--   * an assignment counts when it is invited or confirmed.
--   * p_class_id given (a score write): an assignment to exactly that class, which must be live
--     with a live trial (a soft-deleted class or trial refuses scoring too).
--   * p_class_id NULL (a show-wide question, the problem report): an assignment to a class of a
--     trial of the show (class-only assignments carry no show_id, which
--     get_my_judge_assigned_show_ids() skips) or an assignment that names the show. A trial-only
--     assignment does not count. A deleted class or trial authorizes nobody (soft_delete_class and
--     soft_delete_trial keep the assignment row).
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
   LIMIT 1;

  IF v_person_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_class_id IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.judge_assignments ja
        JOIN public.classes c ON c.id = ja.class_id
        JOIN public.trials t ON t.id = c.trial_id
       WHERE ja.person_id = v_person_id
         AND ja.class_id = p_class_id
         AND ja.status IN ('confirmed', 'invited')
         AND c.deleted_at IS NULL
         AND t.deleted_at IS NULL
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
  );
END;
$$;

REVOKE ALL ON FUNCTION private.can_judge_score_show(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_judge_score_show(uuid, uuid) TO authenticated;

-- Does the caller hold a role at this show? Same people who can score there.
CREATE OR REPLACE FUNCTION private.caller_has_show_role(p_show_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id uuid;
BEGIN
  SELECT s.club_id INTO v_club_id
    FROM public.shows s
   WHERE s.id = p_show_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF coalesce(
       public.is_site_admin()
       OR public.is_show_official(p_show_id)
       OR (v_club_id IS NOT NULL
           AND (public.is_trial_secretary(v_club_id) OR public.is_club_admin(v_club_id))),
       false
     )
  THEN
    RETURN true;
  END IF;

  -- A judge who can score here: the one shared predicate ringside_update_entry also calls.
  IF private.can_judge_score_show(p_show_id) THEN
    RETURN true;
  END IF;

  -- A ringside passcode minted for this show (current generation only): the helper the
  -- show-visibility policies use.
  RETURN coalesce(
    p_show_id::text = (SELECT private.get_current_ringside_staff_show_id()),
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION private.caller_has_show_role(uuid) FROM PUBLIC, anon, authenticated;

-- ringside_update_entry: the body of 20261116041700 (the newest definition), changed only in the
-- v_is_assigned_judge expression, which now calls the shared helper.
CREATE OR REPLACE FUNCTION public.ringside_update_entry(
  p_entry_id uuid,
  p_fields jsonb,
  p_expected_version integer,
  p_client_saved_at timestamptz DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_person_id uuid;
  v_caller_name text;
  v_actor_tier text;
  v_claim_generation text;
  v_passcode_id uuid;
  v_prior_row jsonb;
  v_new_row jsonb;
  v_changes jsonb;
  v_show_id uuid;
  v_class_id uuid;
  v_club_id uuid;
  v_current_version integer;
  v_is_manager boolean;
  v_is_assigned_judge boolean;
  v_is_steward boolean;
  v_claim_kind text;
  v_claim_show_id text;
  v_claim_role text;
  v_claim_person_id uuid;
  v_judge_claim_out_of_scope boolean := false;
  v_has_judge_claim boolean;
  v_has_steward_claim boolean;
  v_allowed text[];
  v_allowed_fields jsonb;
  v_set_clause text;
  v_updated_id uuid;
  v_new_version integer;
  v_replay_version integer;
  v_containment public.ringside_containment;
  v_runorder_checkin_cols constant text[] := ARRAY[
    'run_order', 'check_in_status', 'is_in_ring',
    'ring_entry_time', 'ring_exit_time'
  ];
  v_scoring_cols constant text[] := ARRAY[
    'is_scored', 'result_status',
    'search_time_seconds',
    'area1_time_seconds', 'area2_time_seconds', 'area3_time_seconds', 'area4_time_seconds', 'area5_time_seconds', 'element_time_seconds',
    'total_correct_finds', 'total_incorrect_finds', 'total_faults', 'no_finish_count',
    'area1_correct', 'area1_incorrect', 'area1_faults',
    'area2_correct', 'area2_incorrect', 'area2_faults',
    'area3_correct', 'area3_incorrect', 'area3_faults',
    'total_score', 'points_earned', 'points_possible',
    'bonus_points', 'penalty_points',
    'time_over_limit', 'time_limit_exceeded_seconds',
    'final_placement',
    'judge_notes', 'judge_signature', 'judge_signature_timestamp',
    'disqualification_reason', 'has_video_review', 'video_review_notes',
    'scoring_started_at', 'scoring_completed_at'
  ];
BEGIN
  -- 1. Load the entry's context. Existence is still disclosed for a known UUID,
  -- matching the prior accepted trade-off; version conflicts are not.
  SELECT e.show_id, e.class_id, e.version
    INTO v_show_id, v_class_id, v_current_version
    FROM public.entries e
   WHERE e.id = p_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = v_show_id;

  IF v_show_id IS NULL OR v_club_id IS NULL THEN
    RAISE EXCEPTION 'Entry % has no show/club context', p_entry_id
      USING errcode = '42501';
  END IF;

  -- 2. Resolve the caller to a person record (NULL for a passcode/anon session).
  SELECT p.id, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
    INTO v_caller_person_id, v_caller_name
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  -- 3. Authorization tiers.
  v_is_manager :=
    public.is_site_admin()
    OR public.is_trial_secretary(v_club_id)
    OR public.is_club_admin(v_club_id);

  -- The shared judge predicate (private.can_judge_score_show): an invited or confirmed
  -- assignment to exactly this live class, resolved from auth.uid() as above.
  -- A classless entry grants nothing (the show-wide branch of the helper is for reports only).
  v_is_assigned_judge := v_caller_person_id IS NOT NULL
    AND v_class_id IS NOT NULL
    AND private.can_judge_score_show(v_show_id, v_class_id);

  v_is_steward := EXISTS (
    SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
     WHERE ur.auth_user_id = (SELECT auth.uid())
       AND r.name = 'steward'
       AND ur.is_active
       AND (ur.expires_at IS NULL OR ur.expires_at > now())
       AND (ur.show_id = v_show_id
            OR (ur.show_id IS NULL AND ur.club_id = v_club_id))
  );

  v_claim_kind := (SELECT auth.jwt()) -> 'app_metadata' ->> 'kind';
  v_claim_show_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'show_id'), '');
  v_claim_role := (SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_role';
  v_claim_person_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_person_id'), '')::uuid;
  v_has_judge_claim :=
    v_claim_kind = 'ringside_passcode'
    AND v_claim_show_id IS NOT NULL
    AND v_claim_show_id = v_show_id::text
    AND v_claim_role IN ('judge', 'admin');
  v_has_steward_claim :=
    v_claim_kind = 'ringside_passcode'
    AND v_claim_show_id IS NOT NULL
    AND v_claim_show_id = v_show_id::text
    AND v_claim_role = 'steward';

  IF (v_has_judge_claim OR v_has_steward_claim)
     AND NOT (v_is_manager OR v_is_assigned_judge OR v_is_steward)
     AND public.ringside_claim_generation_current() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Passcode has been regenerated; re-enter a new code'
      USING errcode = '42501';
  END IF;

  -- MYK9-1950: a per-judge passcode scores only the classes assigned to that judge, checked LIVE
  -- against judge_assignments at write time, so a mid-show judge change needs no new code. The
  -- admin code keeps scoring any class. A judge claim with no person id is the old show-wide
  -- shape: the generation check above already refused it as revoked.
  IF v_has_judge_claim AND v_claim_role = 'judge'
     AND NOT public._ringside_judge_in_scope(v_class_id, v_claim_person_id) THEN
    v_has_judge_claim := false;
    v_judge_claim_out_of_scope := true;
  END IF;

  -- The refusal is distinct (RS403) and names the class's judge so the device can say who to see.
  -- A caller who is also a manager, assigned judge or steward never reaches it.
  IF v_judge_claim_out_of_scope
     AND NOT (v_is_manager OR v_is_assigned_judge OR v_is_steward) THEN
    PERFORM public._ringside_raise_class_out_of_scope(v_class_id);
  END IF;

  -- 4. Resolve the writable column allow-list before any OCC conflict response.
  -- This is the security boundary: unauthorized callers must never increment the
  -- health counter or receive current-version DETAIL.
  IF v_is_manager OR v_is_assigned_judge OR v_has_judge_claim THEN
    v_allowed := v_runorder_checkin_cols || v_scoring_cols;
    -- MYK9-1754: name the arm that authorized the write, in the same order.
    v_actor_tier := CASE
      WHEN v_is_manager THEN 'manager'
      WHEN v_is_assigned_judge THEN 'assigned_judge'
      WHEN v_claim_role = 'admin' THEN 'passcode_admin'
      ELSE 'passcode_judge'
    END;
  ELSIF v_is_steward OR v_has_steward_claim THEN
    v_allowed := v_runorder_checkin_cols;
    v_actor_tier := CASE WHEN v_is_steward THEN 'steward' ELSE 'passcode_steward' END;
  ELSE
    RAISE EXCEPTION 'Not authorized to update entry %', p_entry_id
      USING errcode = '42501';
  END IF;

  -- 5. Filter the payload down to the allowed keys present. Pure: reads no row.
  SELECT jsonb_object_agg(je.key, je.value)
    INTO v_allowed_fields
    FROM jsonb_each(p_fields) AS je
   WHERE je.key = ANY(v_allowed);

  -- 6. Authorized OCC precheck. A stale expected_version can never succeed by
  -- retrying unchanged, so reject it before the dynamic UPDATE.
  -- nextval survives the abort and now counts only authorized ringside writers.
  IF p_expected_version IS NOT NULL AND v_current_version IS DISTINCT FROM p_expected_version THEN
    -- MYK9-740: a replay of a write that already landed (its response was
    -- lost) is not a conflict. Same predicate as the late site below.
    v_replay_version := public.ringside_replay_applied_version(p_entry_id, v_allowed_fields);
    IF v_replay_version IS NOT NULL THEN
      RETURN v_replay_version;
    END IF;

    PERFORM nextval('public.ringside_conflict_seq');
    -- MYK9-115 admission control: while the breaker is contained, conflicting
    -- calls back off server-side (rate-caps stale bundles that predate RS429)
    -- and raise a distinguishable code so current clients pause their outbox.
    -- Version-correct calls never take this path (blast-radius decision).
    SELECT * INTO v_containment FROM public.ringside_containment;
    IF FOUND AND v_containment.state = 'contained' THEN
      PERFORM pg_sleep(v_containment.backpressure_ms / 1000.0);
      RAISE EXCEPTION 'Ringside scoring contained; retries paused'
        USING errcode = 'RS429',
              detail = v_current_version::text,
              hint = 'retry_after=60';
    END IF;
    RAISE EXCEPTION 'Version conflict updating entry % (expected %)',
      p_entry_id, p_expected_version
      USING errcode = '40001', detail = v_current_version::text;
  END IF;

  IF v_allowed_fields IS NULL THEN
    RETURN v_current_version;
  END IF;

  -- 7. Build the SET clause from the filtered keys (identifiers from the fixed
  -- allow-list, %I-quoted -> injection-safe).
  SELECT string_agg(format('%I = ($3::public.entries).%I', key, key), ', ')
    INTO v_set_clause
    FROM jsonb_object_keys(v_allowed_fields) AS key;

  -- MYK9-1754: capture the pre-update image for the audit diff. No path that can
  -- reach a containment pg_sleep may hold the row lock (Codex P1 on PR #2436).
  --
  -- Versioned call (the normal path): read WITHOUT a lock. The trigger
  -- entries_version_increment (20260608200000_replication_version_column.sql,
  -- BEFORE UPDATE: NEW.version = OLD.version + 1) bumps version on every UPDATE,
  -- so an UPDATE that matched `version = p_expected_version` modified exactly the
  -- row version p_expected_version. If the image read here carries that version,
  -- it IS the row the UPDATE changed; if not, the UPDATE cannot succeed (it takes
  -- the conflict path, and no audit row is written). The guard after the UPDATE
  -- nulls the image in that impossible case so `old` reads null, never wrong.
  --
  -- Unversioned call (p_expected_version IS NULL): last-write-wins, so a lock-free
  -- read could be stale if another writer commits while the UPDATE waits under
  -- READ COMMITTED. Lock for the read. This path cannot sleep: with no version
  -- predicate the UPDATE misses only when the row is gone, and the late branch
  -- below then finds no row and raises P0002; its pg_sleep sits behind FOUND.
  IF p_expected_version IS NULL THEN
    SELECT to_jsonb(o) INTO v_prior_row
      FROM public.entries o
     WHERE o.id = p_entry_id
       FOR UPDATE;
  ELSE
    SELECT to_jsonb(o) INTO v_prior_row
      FROM public.entries o
     WHERE o.id = p_entry_id;
  END IF;

  -- MYK9-1759: tell the entries audit trigger this row's UPDATE is audited below
  -- (step 10). The value is the entry id, transaction-local, and the trigger only
  -- honors it for this row at trigger depth 1, so placement recalculations the
  -- UPDATE fans out to other rows are still audited by the trigger.
  PERFORM set_config('myk9.score_audit_by_rpc', p_entry_id::text, true);

  -- 8. Apply the update with opt-in optimistic concurrency.
  EXECUTE format(
    'UPDATE public.entries SET %s WHERE id = $1 AND ($2 IS NULL OR version = $2) RETURNING id',
    v_set_clause
  )
  USING p_entry_id, p_expected_version, jsonb_populate_record(NULL::public.entries, v_allowed_fields)
  INTO v_updated_id;

  -- MYK9-1759: close the window straight away, so a later UPDATE in this
  -- transaction (any entry, this one included) is audited by the trigger.
  PERFORM set_config('myk9.score_audit_by_rpc', '', true);

  IF v_updated_id IS NULL THEN
    -- MYK9-740: an identical call that committed while this one waited on the
    -- row lock leaves nothing to conflict with. Same predicate as step 6.
    v_replay_version := public.ringside_replay_applied_version(p_entry_id, v_allowed_fields);
    IF v_replay_version IS NOT NULL THEN
      RETURN v_replay_version;
    END IF;

    SELECT e.version INTO v_current_version FROM public.entries e WHERE e.id = p_entry_id;
    IF FOUND THEN
      PERFORM nextval('public.ringside_conflict_seq');
      -- Same containment gate at the late TOCTOU conflict site (mirrors step 6).
      SELECT * INTO v_containment FROM public.ringside_containment;
      IF FOUND AND v_containment.state = 'contained' THEN
        PERFORM pg_sleep(v_containment.backpressure_ms / 1000.0);
        RAISE EXCEPTION 'Ringside scoring contained; retries paused'
          USING errcode = 'RS429',
                detail = v_current_version::text,
                hint = 'retry_after=60';
      END IF;
      RAISE EXCEPTION 'Version conflict updating entry % (expected %)',
        p_entry_id, p_expected_version
        USING errcode = '40001', detail = v_current_version::text;
    ELSE
      RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
    END IF;
  END IF;

  -- 9. Return the authoritative post-trigger version.
  SELECT e.version INTO v_new_version FROM public.entries e WHERE e.id = p_entry_id;

  -- Defensive (see the pre-image comment before step 8): never record an image
  -- that is not the version the UPDATE matched.
  IF p_expected_version IS NOT NULL
     AND (v_prior_row ->> 'version')::integer IS DISTINCT FROM p_expected_version THEN
    v_prior_row := NULL;
  END IF;

  -- 10. MYK9-1754: audit this write, in the same transaction, only now that the
  -- UPDATE really ran. Every early RETURN above (idempotent replay, nothing
  -- writable in the payload) and every RAISE wrote nothing, so they audit nothing.
  -- Both sides pass through the entries row type so timestamps compare by value.
  v_new_row := to_jsonb(jsonb_populate_record(NULL::public.entries, v_allowed_fields));

  SELECT coalesce(
           jsonb_object_agg(k, jsonb_build_object('old', v_prior_row -> k, 'new', v_new_row -> k)),
           '{}'::jsonb
         )
    INTO v_changes
    FROM jsonb_object_keys(v_allowed_fields) AS k
   WHERE (v_prior_row -> k) IS DISTINCT FROM (v_new_row -> k);

  IF v_actor_tier LIKE 'passcode_%' THEN
    v_claim_generation := (SELECT auth.jwt()) -> 'app_metadata' ->> 'passcode_generation';
    -- MYK9-1950: name the code (and the judge it belongs to) that authorized the write.
    SELECT sp.id INTO v_passcode_id
      FROM public.show_passcodes sp
     WHERE sp.show_id = v_show_id
       AND sp.role = v_claim_role
       AND sp.person_id IS NOT DISTINCT FROM v_claim_person_id
     LIMIT 1;
  END IF;

  INSERT INTO public.entry_score_audit (
    entry_id, class_id, show_id, changes,
    actor_user_id, actor_person_id, actor_display_name, actor_tier,
    passcode_role, passcode_generation, passcode_id, passcode_person_id,
    entry_version, client_saved_at
  ) VALUES (
    p_entry_id, v_class_id, v_show_id, v_changes,
    (SELECT auth.uid()),
    v_caller_person_id,
    v_caller_name,
    v_actor_tier,
    CASE WHEN v_actor_tier LIKE 'passcode_%' THEN v_claim_role END,
    v_claim_generation,
    v_passcode_id,
    CASE WHEN v_actor_tier LIKE 'passcode_%' THEN v_claim_person_id END,
    v_new_version,
    p_client_saved_at
  );

  RETURN v_new_version;
END;
$$;

REVOKE ALL ON FUNCTION public.ringside_update_entry(uuid, jsonb, integer, timestamptz) FROM public;
REVOKE ALL ON FUNCTION public.ringside_update_entry(uuid, jsonb, integer, timestamptz) FROM anon;
GRANT EXECUTE ON FUNCTION public.ringside_update_entry(uuid, jsonb, integer, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_show_day_problem(
  p_kind text,
  p_show_id uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_tz text;
  v_dedupe_key text;
  v_title text;
  v_alert_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  IF p_kind IS NULL OR p_kind NOT IN ('score_stuck', 'short_download') THEN
    RAISE EXCEPTION 'Unknown problem kind' USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'score_stuck' AND p_show_id IS NULL THEN
    RAISE EXCEPTION 'A stuck score names its show' USING ERRCODE = '22023';
  END IF;

  IF p_show_id IS NOT NULL AND NOT private.caller_has_show_role(p_show_id) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  -- The show-local day: the primary live trial's timezone (a soft-deleted trial never picks
  -- it), validated against public.timezone_names because trials.timezone has no CHECK and
  -- AT TIME ZONE raises on a bad name. A show with no live trial, and a platform-level report,
  -- which has no show, use the platform default.
  IF p_show_id IS NOT NULL THEN
    SELECT t.timezone INTO v_tz
      FROM public.trials t
     WHERE t.show_id = p_show_id
       AND t.deleted_at IS NULL
     ORDER BY t.date NULLS LAST, t.id
     LIMIT 1;
  END IF;
  v_tz := coalesce(
    (SELECT n.name FROM public.timezone_names n WHERE n.name = v_tz),
    'America/New_York'
  );

  v_dedupe_key := p_kind || ':' || coalesce(p_show_id::text, 'platform') || ':'
    || to_char((now() AT TIME ZONE v_tz)::date, 'YYYY-MM-DD');

  v_title := CASE p_kind
    WHEN 'score_stuck' THEN 'A score has not saved for 10 minutes'
    ELSE 'A device downloaded a short copy of the show'
  END;

  -- operator_alerts_show_day_problem_key_idx holds one row per key, open or resolved, so any
  -- report after the first is a no-op insert; a no-op fires no AFTER INSERT trigger and never
  -- pages. The insert of a new row is what pages (trg_notify_operator_page).
  INSERT INTO public.operator_alerts (
    source, severity, title, dedupe_key, urgent, page_kind, page_show_id, page_state
  )
  VALUES (
    'report_show_day_problem', 'error', v_title, v_dedupe_key, true, p_kind, p_show_id, 'pending'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_alert_id;

  RETURN CASE WHEN v_alert_id IS NULL THEN 'already_open' ELSE 'reported' END;
END;
$$;

COMMENT ON FUNCTION public.report_show_day_problem(text, uuid) IS
  'MYK9-2402: a device reports a score stuck 10 minutes online or a short download. One urgent operator_alerts row per kind, show and show-local day (the insert trigger pages it); a later report that day, open or resolved, returns already_open and pages nobody. Authenticated only.';

-- Default privileges grant EXECUTE on new functions, so the client roles are set explicitly.
REVOKE ALL ON FUNCTION public.report_show_day_problem(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_show_day_problem(text, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
