-- MYK9-2402 (PR2b): the show-day problems a device reports.
--
-- Plan: docs/plan-operator-phone-alerts.md (proposed shape 3, "Details settled in review").
-- Owner decisions 2026-11-28: a score stuck on an online device for 10 minutes, and a
-- short download, are reported by one RPC. Push only; sign-in failures are out.
--
-- public.report_show_day_problem(p_kind, p_show_id):
--   * authenticated only (a ringside passcode session is an authenticated anonymous-user
--     JWT and counts); anon is revoked, and a missing auth.uid() is refused too.
--   * p_kind is 'score_stuck' or 'short_download'.
--   * score_stuck needs p_show_id and a role at that show. short_download with a show needs
--     the role; with a NULL show any signed-in caller may report a platform-level row.
--   * rate limited twice: per caller and key (one report per 5 minutes), and per key whoever
--     calls (no new row when one with the same key was created in the last 30 minutes,
--     resolved or not). The second cap holds against throwaway identities: anyone can mint a
--     fresh anonymous user, and a null-show short_download needs no role, so the per-caller
--     limit alone would let a resolved alert be re-paged by a new identity each time.
--   * inserts one unresolved urgent operator_alerts row keyed by kind and show with NO date,
--     page_kind set, and page_show_id set only for a verified show. A second call while the
--     row is open keeps the one row. The existing insert trigger (trg_notify_operator_page)
--     pages it; this function never posts to page-operator itself.
-- Returns 'reported', 'already_open' or 'rate_limited'.
--
-- The role check is the same set of people who can score at the show: a site admin, a
-- secretary or club admin of the show's club, a show official (steward), a judge assigned
-- at the show, or a ringside passcode session minted for this show.

BEGIN;

-- Per caller and key (kind:show or kind:platform): when the caller last reported. Written only by the function below.
CREATE TABLE public.show_day_problem_reports (
  auth_user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dedupe_key       text NOT NULL,
  last_reported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (auth_user_id, dedupe_key)
);

COMMENT ON TABLE public.show_day_problem_reports IS
  'MYK9-2402: rate-limit ledger for report_show_day_problem, one row per caller and key. No client access.';

ALTER TABLE public.show_day_problem_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.show_day_problem_reports FORCE ROW LEVEL SECURITY;

-- Default privileges grant anon full CRUD on a new table; revoke explicitly. Only the
-- SECURITY DEFINER function (table owner) and service_role touch this table.
REVOKE ALL ON TABLE public.show_day_problem_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.show_day_problem_reports TO service_role;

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

  -- Judges assigned at the show, and a ringside passcode minted for this show (current
  -- generation only): the helpers the show-visibility policies use.
  RETURN coalesce(
    p_show_id IN (SELECT private.get_my_judge_assigned_show_ids())
    OR p_show_id::text = (SELECT private.get_current_ringside_staff_show_id()),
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
  v_dedupe_key text := p_kind || ':' || coalesce(p_show_id::text, 'platform');
  v_title text;
  v_allowed boolean;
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

  -- At most one row per key per 30 minutes, whoever calls and whether or not the owner has
  -- resolved the last one: a fresh anonymous identity cannot re-page a resolved alert.
  IF EXISTS (
    SELECT 1
      FROM public.operator_alerts a
     WHERE a.source = 'report_show_day_problem'
       AND a.dedupe_key = v_dedupe_key
       AND a.created_at > now() - interval '30 minutes'
  ) THEN
    RETURN 'rate_limited';
  END IF;

  -- One report per caller and key per 5 minutes. The conditional upsert is atomic: a second
  -- call inside the window updates nothing and returns no row.
  INSERT INTO public.show_day_problem_reports AS r (auth_user_id, dedupe_key, last_reported_at)
  VALUES (v_uid, v_dedupe_key, now())
  ON CONFLICT (auth_user_id, dedupe_key) DO UPDATE
    SET last_reported_at = now()
    WHERE r.last_reported_at <= now() - interval '5 minutes'
  RETURNING true INTO v_allowed;

  IF v_allowed IS NULL THEN
    RETURN 'rate_limited';
  END IF;

  -- No date in the key: an incident open across midnight stays one row and one page.
  v_title := CASE p_kind
    WHEN 'score_stuck' THEN 'A score has not saved for 10 minutes'
    ELSE 'A device downloaded a short copy of the show'
  END;

  -- The partial unique index (source, dedupe_key) WHERE resolved_at IS NULL turns a second
  -- open report into a no-op, and a no-op insert fires no AFTER INSERT trigger, so it
  -- never pages twice. The insert of a new row is what pages (trg_notify_operator_page).
  INSERT INTO public.operator_alerts (
    source, severity, title, dedupe_key, urgent, page_kind, page_show_id, page_state
  )
  VALUES (
    'report_show_day_problem', 'error', v_title, v_dedupe_key, true, p_kind, p_show_id, 'pending'
  )
  ON CONFLICT (source, dedupe_key) WHERE resolved_at IS NULL AND dedupe_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_alert_id;

  RETURN CASE WHEN v_alert_id IS NULL THEN 'already_open' ELSE 'reported' END;
END;
$$;

COMMENT ON FUNCTION public.report_show_day_problem(text, uuid) IS
  'MYK9-2402: a device reports a score stuck 10 minutes online or a short download. Inserts or keeps one unresolved urgent operator_alerts row (the insert trigger pages it). Authenticated only; rate limited per caller and key, and per key whoever calls.';

-- Default privileges grant EXECUTE on new functions, so the client roles are set explicitly.
REVOKE ALL ON FUNCTION public.report_show_day_problem(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_show_day_problem(text, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
