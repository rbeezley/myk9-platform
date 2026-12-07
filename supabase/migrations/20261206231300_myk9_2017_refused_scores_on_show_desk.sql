-- MYK9-2017: the secretary sees on Show Desk when a judge's device had scores refused.
--
-- Plan: docs/plan-refused-scores-on-show-desk.md. Owner decision 2026-12-06: the judge's device
-- sends a SECOND call to report each refusal; ringside_update_entry stays untouched (it raises
-- and rolls back, so it cannot record its own refusal). Show Desk lists refused scores by dog,
-- with the values, so the secretary can key them.
--
-- public.ringside_refused_scores: one row per refused score version, keyed by the device's
-- queue mutation id. No client role reads or writes the table directly; three functions do.
--
-- public.report_refused_score(p_mutation_id, p_entry_id, p_fields, p_reason, p_failure_kind):
--   * authenticated only (a ringside passcode session is an authenticated anonymous-user JWT);
--     anon is revoked and a missing auth.uid() is refused.
--   * the caller needs a role at the entry's show: private.caller_has_show_role, the same set of
--     people who can score there (MYK9-2402).
--   * the show and class come from the entry, never from the caller. Only scoring columns are
--     kept from p_fields (ringside_update_entry's own v_scoring_cols); the reason is capped.
--   * who reported is resolved here: a passcode claim's judge person (or the admin code), else
--     the signed-in person. A device's word for that is never taken.
--   * idempotent: the same mutation id twice is one row ('already_reported').
--   * bounded: at most 500 reports per caller per show, so a looping device cannot flood it.
--
-- public.list_open_refused_scores(p_show_id): show managers only (public.can_manage_show).
--   The newest open report per dog. A report is open until a manager marks it handled, or a
--   score for that dog is saved on the server after it was reported (an entry_score_audit row
--   by a person, not the 'system' placement recalculation, that changes a score column; a
--   check-in, run-order or ring-status write does not): the judge's Try again, a correction,
--   or the secretary keying it all close it.
--
-- public.mark_refused_score_handled(p_report_id): show managers only. Closes that report and
--   every older open report for the same dog.

BEGIN;

CREATE TABLE public.ringside_refused_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mutation_id text NOT NULL,
  entry_id uuid NOT NULL REFERENCES public.entries (id) ON DELETE CASCADE,
  -- No foreign key: the entry's own cascade removes the row with its show, and a key to
  -- shows would be an edge hard_delete_show's reviewed manifest does not list.
  show_id uuid NOT NULL,
  class_id uuid NOT NULL,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text,
  failure_kind text,
  reporter_user_id uuid NOT NULL,
  reporter_person_id uuid,
  reporter_role text,
  reported_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz,
  handled_by uuid,
  CONSTRAINT ringside_refused_scores_mutation_key UNIQUE (mutation_id),
  CONSTRAINT ringside_refused_scores_mutation_id_check
    CHECK (char_length(mutation_id) BETWEEN 1 AND 100),
  CONSTRAINT ringside_refused_scores_reason_check
    CHECK (reason IS NULL OR char_length(reason) <= 500),
  CONSTRAINT ringside_refused_scores_failure_kind_check
    CHECK (failure_kind IS NULL OR failure_kind IN ('authorization', 'permanent', 'max-retries')),
  CONSTRAINT ringside_refused_scores_reporter_role_check
    CHECK (reporter_role IS NULL OR reporter_role IN ('judge', 'admin', 'steward'))
);

CREATE INDEX ringside_refused_scores_show_open_idx
  ON public.ringside_refused_scores (show_id, entry_id, reported_at DESC)
  WHERE handled_at IS NULL;
CREATE INDEX ringside_refused_scores_reporter_idx
  ON public.ringside_refused_scores (reporter_user_id, show_id);
CREATE INDEX ringside_refused_scores_entry_idx
  ON public.ringside_refused_scores (entry_id);

COMMENT ON TABLE public.ringside_refused_scores IS
  'MYK9-2017: a score a judge''s device saved and the server refused, reported by the device in a second call. Read and written only through report_refused_score, list_open_refused_scores and mark_refused_score_handled.';

ALTER TABLE public.ringside_refused_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ringside_refused_scores FORCE ROW LEVEL SECURITY;
-- No client role reaches the table. Default privileges would grant anon full CRUD.
REVOKE ALL ON public.ringside_refused_scores FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ringside_refused_scores TO service_role;

-- Deny-all disposition: no API role may read or write a report; the SECURITY DEFINER
-- functions (owner) and service_role (BYPASSRLS) are the only users.
CREATE POLICY ringside_refused_scores_deny_all
  ON public.ringside_refused_scores
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE FUNCTION public.report_refused_score(
  p_mutation_id text,
  p_entry_id uuid,
  p_fields jsonb,
  p_reason text DEFAULT NULL,
  p_failure_kind text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  -- ringside_update_entry's v_scoring_cols (20261204043900): only the score itself is kept.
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
  v_show_id uuid;
  v_class_id uuid;
  v_fields jsonb;
  v_claim jsonb := (SELECT auth.jwt()) -> 'app_metadata';
  v_role text;
  v_person_id uuid;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  IF p_mutation_id IS NULL OR char_length(p_mutation_id) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'A refused score names its change' USING ERRCODE = '22023';
  END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN
    RAISE EXCEPTION 'A refused score carries its values' USING ERRCODE = '22023';
  END IF;
  IF p_failure_kind IS NOT NULL
     AND p_failure_kind NOT IN ('authorization', 'permanent', 'max-retries') THEN
    RAISE EXCEPTION 'Unknown failure kind' USING ERRCODE = '22023';
  END IF;

  SELECT e.show_id, e.class_id INTO v_show_id, v_class_id
    FROM public.entries e
   WHERE e.id = p_entry_id;
  -- An unknown entry and one the caller has no role at answer the same.
  IF v_show_id IS NULL OR v_class_id IS NULL
     OR NOT private.caller_has_show_role(v_show_id) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  IF (SELECT count(*) FROM public.ringside_refused_scores r
       WHERE r.reporter_user_id = v_uid AND r.show_id = v_show_id) >= 500 THEN
    RAISE EXCEPTION 'Too many refused scores reported' USING ERRCODE = '54000';
  END IF;

  SELECT coalesce(jsonb_object_agg(je.key, je.value), '{}'::jsonb)
    INTO v_fields
    FROM jsonb_each(p_fields) AS je
   WHERE je.key = ANY(v_scoring_cols);

  -- Who reported: a passcode claim for this show names its role (and, for a judge code, the
  -- judge); otherwise the signed-in person.
  IF v_claim ->> 'kind' = 'ringside_passcode'
     AND v_claim ->> 'show_id' = v_show_id::text
     AND v_claim ->> 'ringside_role' IN ('judge', 'admin', 'steward') THEN
    v_role := v_claim ->> 'ringside_role';
    IF v_role = 'judge' THEN
      SELECT p.id INTO v_person_id
        FROM public.people p
       WHERE p.id::text = nullif(v_claim ->> 'ringside_person_id', '');
    END IF;
  ELSE
    SELECT p.id INTO v_person_id
      FROM public.people p
     WHERE p.auth_user_id = v_uid
     LIMIT 1;
  END IF;

  INSERT INTO public.ringside_refused_scores (
    mutation_id, entry_id, show_id, class_id, fields, reason, failure_kind,
    reporter_user_id, reporter_person_id, reporter_role
  ) VALUES (
    p_mutation_id, p_entry_id, v_show_id, v_class_id, v_fields, left(p_reason, 500),
    p_failure_kind, v_uid, v_person_id, v_role
  )
  ON CONFLICT (mutation_id) DO NOTHING
  RETURNING id INTO v_id;

  RETURN CASE WHEN v_id IS NULL THEN 'already_reported' ELSE 'reported' END;
END;
$$;

COMMENT ON FUNCTION public.report_refused_score(text, uuid, jsonb, text, text) IS
  'MYK9-2017: a judge''s device reports a score the server refused. Caller needs a role at the entry''s show; show, class and reporter are resolved here; scoring columns only; one row per mutation id.';

REVOKE ALL ON FUNCTION public.report_refused_score(text, uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_refused_score(text, uuid, jsonb, text, text)
  TO authenticated, service_role;

CREATE FUNCTION public.list_open_refused_scores(p_show_id uuid)
RETURNS TABLE (
  id uuid,
  entry_id uuid,
  class_id uuid,
  class_name text,
  armband text,
  dog_call_name text,
  fields jsonb,
  reason text,
  failure_kind text,
  reporter_role text,
  reporter_name text,
  reported_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT coalesce(public.can_manage_show(p_show_id), false) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (r.entry_id)
         r.id, r.entry_id, r.class_id, c.name, e.armband, d.call_name,
         r.fields, r.reason, r.failure_kind, r.reporter_role,
         nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
         r.reported_at
    FROM public.ringside_refused_scores r
    JOIN public.entries e ON e.id = r.entry_id
    LEFT JOIN public.classes c ON c.id = r.class_id
    LEFT JOIN public.dogs d ON d.id = e.dog_id
    LEFT JOIN public.people p ON p.id = r.reporter_person_id
   WHERE r.show_id = p_show_id
     AND r.handled_at IS NULL
     AND e.deleted_at IS NULL
     -- A score a person saved for this dog after the report closes it. Only a change to the
     -- score itself counts: ringside_update_entry also audits check-ins, run order and ring
     -- status, and a placement is the system's (or a hand ranking), never the judge's score.
     AND NOT EXISTS (
       SELECT 1 FROM public.entry_score_audit a
        WHERE a.entry_id = r.entry_id
          AND a.changed_at > r.reported_at
          AND a.actor_tier <> 'system'
          AND a.changes ?| ARRAY[
            'is_scored', 'result_status',
            'search_time_seconds',
            'area1_time_seconds', 'area2_time_seconds', 'area3_time_seconds', 'area4_time_seconds',
            'area5_time_seconds', 'element_time_seconds',
            'total_correct_finds', 'total_incorrect_finds', 'total_faults', 'no_finish_count',
            'area1_correct', 'area1_incorrect', 'area1_faults',
            'area2_correct', 'area2_incorrect', 'area2_faults',
            'area3_correct', 'area3_incorrect', 'area3_faults',
            'total_score', 'points_earned', 'points_possible',
            'bonus_points', 'penalty_points',
            'time_over_limit', 'time_limit_exceeded_seconds',
            'disqualification_reason',
            'scoring_completed_at'
          ]
     )
   ORDER BY r.entry_id, r.reported_at DESC, r.id;
END;
$$;

COMMENT ON FUNCTION public.list_open_refused_scores(uuid) IS
  'MYK9-2017: Show Desk''s refused scores, newest open report per dog. Show managers only. Open until handled, or until a person saves a score for the dog after the report.';

REVOKE ALL ON FUNCTION public.list_open_refused_scores(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_open_refused_scores(uuid) TO authenticated, service_role;

CREATE FUNCTION public.mark_refused_score_handled(p_report_id uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_entry_id uuid;
  v_reported_at timestamptz;
  v_count integer;
BEGIN
  SELECT r.show_id, r.entry_id, r.reported_at
    INTO v_show_id, v_entry_id, v_reported_at
    FROM public.ringside_refused_scores r
   WHERE r.id = p_report_id;

  IF (SELECT auth.uid()) IS NULL OR v_show_id IS NULL
     OR NOT coalesce(public.can_manage_show(v_show_id), false) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  UPDATE public.ringside_refused_scores r
     SET handled_at = now(), handled_by = (SELECT auth.uid())
   WHERE r.entry_id = v_entry_id
     AND r.handled_at IS NULL
     AND r.reported_at <= v_reported_at;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.mark_refused_score_handled(uuid) IS
  'MYK9-2017: a show manager closes a refused-score report and every older open report for the same dog. Returns how many closed.';

REVOKE ALL ON FUNCTION public.mark_refused_score_handled(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_refused_score_handled(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
