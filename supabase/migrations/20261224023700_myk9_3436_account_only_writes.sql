-- MYK9-3436: account-only writes require an account.
--
-- A ringside passcode session is an anonymous sign-in: it has the `authenticated`
-- role but no account behind it. It keeps the ringside RPCs and a few writes to
-- its own device state; every other write is refused. The classification is
-- pinned by supabase/tests/myk9_3436_account_only_writes_test.sql, which fails
-- when a new write path appears without one.

-- 0. An anonymous user never holds a people row. Everything keyed on a person
--    (roles, profiles, entries, dogs, requests) rests on this one rule, so it is
--    enforced on the row itself, whoever writes it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.people p
               JOIN auth.users u ON u.id = p.auth_user_id
              WHERE u.is_anonymous) THEN
    RAISE EXCEPTION 'MYK9-3436: an anonymous user already holds a people row';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.refuse_anonymous_person_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = NEW.auth_user_id AND u.is_anonymous) THEN
    RAISE EXCEPTION 'Sign in with an account to do this' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_anonymous_person_link() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER refuse_anonymous_person_link
  BEFORE INSERT OR UPDATE OF auth_user_id ON public.people
  FOR EACH ROW
  WHEN (NEW.auth_user_id IS NOT NULL)
  EXECUTE FUNCTION private.refuse_anonymous_person_link();

-- 1. Direct writes. A restrictive policy narrows whatever the permissive ones
--    allow, on every public table that has a write policy a signed-in session
--    can reach. SECURITY DEFINER functions are not affected (section 2).
--    Kept open for an anonymous session, deliberately:
--      show_announcement_reads  ringside announcements are marked read
--      user_preferences         its own device settings
--      analytics_events         its own install telemetry
--      platform_waitlist        a public form, open to `anon` as well
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT p.schemaname, p.tablename
      FROM pg_catalog.pg_policies p
     WHERE (p.schemaname = 'public' OR (p.schemaname = 'storage' AND p.tablename = 'objects'))
       AND p.cmd <> 'SELECT'
       AND p.permissive = 'PERMISSIVE'
       -- A deny-all policy admits nobody, so there is nothing to narrow.
       AND (coalesce(p.qual, p.with_check, '') <> 'false'
         OR coalesce(p.with_check, p.qual, '') <> 'false')
       AND p.roles && ARRAY['authenticated', 'public']::name[]
       AND p.tablename NOT IN (
         'show_announcement_reads', 'user_preferences', 'analytics_events', 'platform_waitlist'
       )
  LOOP
    EXECUTE format(
      'CREATE POLICY account_only_insert ON %I.%I AS RESTRICTIVE FOR INSERT TO authenticated '
      'WITH CHECK ((SELECT public.is_real_account()))', r.schemaname, r.tablename);
    EXECUTE format(
      'CREATE POLICY account_only_update ON %I.%I AS RESTRICTIVE FOR UPDATE TO authenticated '
      'USING ((SELECT public.is_real_account())) WITH CHECK ((SELECT public.is_real_account()))',
      r.schemaname, r.tablename);
    EXECUTE format(
      'CREATE POLICY account_only_delete ON %I.%I AS RESTRICTIVE FOR DELETE TO authenticated '
      'USING ((SELECT public.is_real_account()))', r.schemaname, r.tablename);
  END LOOP;
END;
$$;

-- 2. Functions that run with their owner's rights skip row policies. These
--    triggers cover the tables such functions could write for a caller that has
--    no role anywhere, and only tables no ringside write touches. The two keyed on
--    the auth user alone also guard UPDATE, so a row that already exists is covered.
CREATE OR REPLACE FUNCTION private.require_account_for_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Sign in with an account to do this' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.require_account_for_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER require_account_for_write
  BEFORE INSERT ON public.people
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

CREATE TRIGGER require_account_for_write
  BEFORE INSERT ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

CREATE TRIGGER require_account_for_write
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

CREATE TRIGGER require_account_for_write
  BEFORE INSERT OR UPDATE ON public.calendar_feed_tokens
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

CREATE TRIGGER require_account_for_write
  BEFORE INSERT OR UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

-- 3. Reports. Recreated from 20261204043900 with one added block.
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
  v_passcode_show uuid;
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

  -- MYK9-3436: one rule for passcode sessions, whether or not the report names a show.
  -- The passcode's show is a live show whose current passcode (any role) this session
  -- holds. It stands in when no show is named, so a passcode session never reports for
  -- the whole platform, and it lets every role report a short download there. It grants
  -- nothing else: a stuck score still needs a show role.
  IF public.ringside_claim_generation_current() IS TRUE THEN
    SELECT sh.id INTO v_passcode_show
      FROM public.shows sh
     WHERE sh.id::text = (auth.jwt() -> 'app_metadata' ->> 'show_id')
       AND sh.deleted_at IS NULL;
  END IF;

  IF p_show_id IS NULL AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    p_show_id := v_passcode_show;
    IF p_show_id IS NULL THEN
      RAISE EXCEPTION 'Sign in with an account to do this' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_show_id IS NOT NULL
     AND NOT (p_kind = 'short_download' AND p_show_id IS NOT DISTINCT FROM v_passcode_show)
     AND NOT private.caller_has_show_role(p_show_id) THEN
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

REVOKE ALL ON FUNCTION public.report_show_day_problem(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_show_day_problem(text, uuid) TO authenticated, service_role;
