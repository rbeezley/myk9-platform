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
       AND (coalesce(p.qual, 'false') <> 'false' OR coalesce(p.with_check, 'false') <> 'false')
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
--    no role anywhere. INSERT only, and only on tables no ringside write touches.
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
  BEFORE INSERT ON public.calendar_feed_tokens
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

CREATE TRIGGER require_account_for_write
  BEFORE INSERT ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION private.require_account_for_write();

-- A passcode session reports problems for its own show, which the function
-- checks. Some reports name no show (a short download of a trial-scoped table):
-- a current staff passcode files those under its own show. Without one, a report
-- that names no show needs an account.
CREATE OR REPLACE FUNCTION private.scope_showless_problem_report()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  v_show_id text;
BEGIN
  IF NOT coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RETURN NEW;
  END IF;
  v_show_id := private.get_current_ringside_staff_show_id();
  IF v_show_id IS NULL THEN
    RAISE EXCEPTION 'Sign in with an account to do this' USING ERRCODE = '42501';
  END IF;
  NEW.page_show_id := v_show_id::uuid;
  NEW.dedupe_key := replace(NEW.dedupe_key, ':platform:', ':' || v_show_id || ':');
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.scope_showless_problem_report() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER scope_showless_problem_report
  BEFORE INSERT ON public.operator_alerts
  FOR EACH ROW
  WHEN (NEW.source = 'report_show_day_problem' AND NEW.page_show_id IS NULL)
  EXECUTE FUNCTION private.scope_showless_problem_report();
