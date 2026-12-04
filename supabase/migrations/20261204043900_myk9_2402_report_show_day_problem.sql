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
-- at the show (an assignment to any of its classes, as ringside_update_entry checks, or one
-- naming the show; a deleted class or trial authorizes nobody), or a ringside passcode session
-- minted for this show.

BEGIN;

-- One row per key for this source, open or resolved: the dedupe that makes a resolved alert
-- stay quiet for the rest of the show-local day. The general partial index
-- (source, dedupe_key) WHERE resolved_at IS NULL stays as it is for every other source.
CREATE UNIQUE INDEX operator_alerts_show_day_problem_key_idx
  ON public.operator_alerts (dedupe_key)
  WHERE source = 'report_show_day_problem';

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

  -- A judge who can score here: ringside_update_entry's assigned-judge predicate (the caller's
  -- person, an invited or confirmed assignment), widened from one class to the show. It matches
  -- class-only assignments (show_id NULL), which the show-visibility helper
  -- get_my_judge_assigned_show_ids() skips, and an assignment that names the show. A deleted
  -- class or trial authorizes nobody: soft_delete_class and soft_delete_trial keep the assignment
  -- row, so the live check is on the parents the assignment names (the show was checked above).
  IF EXISTS (
    SELECT 1
      FROM public.judge_assignments ja
      LEFT JOIN public.classes c ON c.id = ja.class_id
      LEFT JOIN public.trials t ON t.id = coalesce(c.trial_id, ja.trial_id)
     WHERE ja.person_id = (
             SELECT p.id FROM public.people p
              WHERE p.auth_user_id = (SELECT auth.uid())
              LIMIT 1
           )
       AND ja.status IN ('confirmed', 'invited')
       AND coalesce(t.show_id, ja.show_id) = p_show_id
       AND (ja.class_id IS NULL OR c.deleted_at IS NULL)
       AND (t.id IS NULL OR t.deleted_at IS NULL)
  ) THEN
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
