-- MYK9-3069 (PR 1 of 2): follow a club, get one email when its entries open.
--
-- Owner decision 2026-12-15 (card): the alert goes out when entries OPEN, once per show per follower.
-- Mockup: /mnt/project-files/myk9-3069/mockup.png. Plan: docs/plan-secreterrier-gaps.md item 9.
--
-- What this adds:
--   * public.club_follow_settings   one row per club that turned following on (default off, by plan)
--   * public.club_follows           (account, club) pairs, each with its own unguessable unsubscribe token
--   * public.club_follow_alerts     one row per (show, account): the claim that keeps a re-run from mailing twice
--   * follow_club, unfollow_club, unfollow_club_by_token, get_club_follow_state, set_club_follow_enabled,
--     get_club_follower_count, get_my_followed_clubs
--   * public.claim_club_follow_alerts / finish_club_follow_alert   service_role only, used by the edge function
--   * cron job club-follow-alerts every 10 minutes (only once packet_cron_secret exists in Vault)
--
-- Who gets an alert: an account that followed the club BEFORE the entry window opened, whose
-- notification_preferences do not turn email off (no row = on, the column default), for a published or upcoming show
-- whose window opened in the last 2 days and has not closed. Followers who joined after it opened can already see
-- the show open. Moving the dates later never re-sends: the (show, account) row is permanent.
--
-- No foreign keys to clubs, shows or auth.users on purpose: hard_delete_show's reviewed FK manifest refuses an
-- unclassified edge into shows, and a follow row is a few bytes. The candidate query joins clubs and shows and
-- skips deleted ones, so an orphan row is never mailed.
--
-- Access: no client writes any table directly. anon is revoked explicitly (default privileges here grant anon full
-- CRUD on every new table, MYK9-93). unfollow_club_by_token is the one anon-callable function: the token is a random
-- uuid in the exhibitor's own email, it can only delete that one follow, and it answers the same for any token.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Behavioral test: supabase/tests/myk9_3069_club_follows_test.sql.
-- Rollback: a follow-up migration that unschedules the cron job and drops the functions and three tables.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.club_follow_settings (
  club_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
COMMENT ON TABLE public.club_follow_settings IS
  'MYK9-3069: a club that lets exhibitors follow it. No row means off. Written only by set_club_follow_enabled.';

CREATE TABLE public.club_follows (
  auth_user_id uuid NOT NULL,
  club_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  unsubscribe_token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  PRIMARY KEY (auth_user_id, club_id)
);
CREATE INDEX club_follows_club_idx ON public.club_follows (club_id);
COMMENT ON TABLE public.club_follows IS
  'MYK9-3069: an exhibitor account following a club. Written only by follow_club, unfollow_club and unfollow_club_by_token.';

CREATE TABLE public.club_follow_alerts (
  show_id uuid NOT NULL,
  auth_user_id uuid NOT NULL,
  club_id uuid NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1,
  sent_at timestamptz,
  PRIMARY KEY (show_id, auth_user_id)
);
COMMENT ON TABLE public.club_follow_alerts IS
  'MYK9-3069: one row per (show, follower) the moment an alert is claimed. sent_at stays null until the provider accepted the email; a claim with no sent_at older than 15 minutes is retried up to 3 times. Never deleted, so a changed entry date cannot send twice.';

ALTER TABLE public.club_follow_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_follow_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.club_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_follows FORCE ROW LEVEL SECURITY;
ALTER TABLE public.club_follow_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_follow_alerts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.club_follow_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.club_follows FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.club_follow_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_follow_settings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_follows TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_follow_alerts TO service_role;
-- An account reads only its own follows (the settings list); everything else goes through the functions below.
GRANT SELECT ON public.club_follows TO authenticated;

CREATE POLICY club_follows_own_select ON public.club_follows
  FOR SELECT TO authenticated
  USING (auth_user_id = (SELECT auth.uid()));

CREATE POLICY club_follow_settings_deny_all ON public.club_follow_settings
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY club_follow_alerts_deny_all ON public.club_follow_alerts
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- The person-merge column map (MYK9-2883) must name every column that points at a sign-in. A follow belongs to the
-- sign-in that made it and stays with it when two people are merged: a convenience, never evidence or money, and
-- re-following is one tap.
INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('club_follows', 'auth_user_id', 'sign_in', 'stays', 'a follow belongs to the sign-in that made it'),
  ('club_follow_alerts', 'auth_user_id', 'sign_in', 'stays', 'history: the alert already sent to that sign-in'),
  ('club_follow_settings', 'updated_by', 'sign_in', 'stays', 'history')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Who may switch following on for a club: a site admin, the club's secretary, or a club admin.
-- ---------------------------------------------------------------------------
CREATE FUNCTION private.can_manage_club_follows(p_club_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_club_id IS NOT NULL
     AND ((SELECT public.is_site_admin())
          OR (SELECT public.is_trial_secretary(p_club_id))
          OR (SELECT public.is_club_admin(p_club_id)));
$$;
REVOKE ALL ON FUNCTION private.can_manage_club_follows(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_club_follows(uuid) TO authenticated, service_role;

CREATE FUNCTION public.set_club_follow_enabled(p_club_id uuid, p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (SELECT private.can_manage_club_follows(p_club_id)) THEN
    RAISE EXCEPTION 'Only the club''s secretary or a club admin can change this.' USING ERRCODE = '42501';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Choose on or off.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = p_club_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'That club was not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.club_follow_settings (club_id, enabled, updated_at, updated_by)
  VALUES (p_club_id, p_enabled, now(), (SELECT auth.uid()))
  ON CONFLICT (club_id) DO UPDATE
    SET enabled = EXCLUDED.enabled, updated_at = now(), updated_by = EXCLUDED.updated_by;
  RETURN p_enabled;
END;
$$;
REVOKE ALL ON FUNCTION public.set_club_follow_enabled(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_club_follow_enabled(uuid, boolean) TO authenticated, service_role;

-- A manager's follower count. Counts only; nobody gets another account's identity.
CREATE FUNCTION public.get_club_follow_admin_state(p_club_id uuid)
RETURNS TABLE (enabled boolean, follower_count integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (SELECT private.can_manage_club_follows(p_club_id)) THEN
    RAISE EXCEPTION 'Only the club''s secretary or a club admin can see this.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT COALESCE((SELECT s.enabled FROM public.club_follow_settings s WHERE s.club_id = p_club_id), false),
         (SELECT count(*)::integer FROM public.club_follows f WHERE f.club_id = p_club_id);
END;
$$;
REVOKE ALL ON FUNCTION public.get_club_follow_admin_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_club_follow_admin_state(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The exhibitor's side
-- ---------------------------------------------------------------------------
-- Whether the Follow button shows (the club allows it) and whether this account already follows.
CREATE FUNCTION public.get_club_follow_state(p_club_id uuid)
RETURNS TABLE (enabled boolean, following boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT s.enabled FROM public.club_follow_settings s WHERE s.club_id = p_club_id), false),
         EXISTS (SELECT 1 FROM public.club_follows f
                  WHERE f.club_id = p_club_id AND f.auth_user_id = (SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.get_club_follow_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_club_follow_state(uuid) TO authenticated, service_role;

CREATE FUNCTION public.follow_club(p_club_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  -- A Ringside passcode session is an anonymous Supabase sign-in with its own uid. It has no email, is cleaned up
  -- later, and (with no foreign key here) would leave a follow behind that nobody can ever be mailed for.
  IF v_uid IS NULL OR COALESCE(((SELECT auth.jwt()) ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Sign in to follow a club.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.club_follow_settings s
                  JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
                 WHERE s.club_id = p_club_id AND s.enabled) THEN
    RAISE EXCEPTION 'This club is not taking followers.' USING ERRCODE = '55000';
  END IF;
  -- A sane ceiling per account, so one account cannot be made to hold thousands of rows.
  IF (SELECT count(*) FROM public.club_follows f WHERE f.auth_user_id = v_uid) >= 200
     AND NOT EXISTS (SELECT 1 FROM public.club_follows f WHERE f.auth_user_id = v_uid AND f.club_id = p_club_id) THEN
    RAISE EXCEPTION 'You are following the most clubs allowed.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.club_follows (auth_user_id, club_id) VALUES (v_uid, p_club_id)
  ON CONFLICT (auth_user_id, club_id) DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.follow_club(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.follow_club(uuid) TO authenticated, service_role;

CREATE FUNCTION public.unfollow_club(p_club_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Sign in to change the clubs you follow.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.club_follows f WHERE f.club_id = p_club_id AND f.auth_user_id = (SELECT auth.uid());
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.unfollow_club(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unfollow_club(uuid) TO authenticated, service_role;

-- The email's "stop these alerts" link. Anyone holding the token (it is in the exhibitor's own email) may use it; it
-- deletes that one follow and always answers the same, so it cannot be used to test which tokens exist.
CREATE FUNCTION public.unfollow_club_by_token(p_token uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH gone AS (DELETE FROM public.club_follows f WHERE f.unsubscribe_token = p_token RETURNING 1)
  SELECT true;
$$;
REVOKE ALL ON FUNCTION public.unfollow_club_by_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unfollow_club_by_token(uuid) TO anon, authenticated, service_role;

-- The settings list: the clubs this account follows, by name.
CREATE FUNCTION public.get_my_followed_clubs()
RETURNS TABLE (club_id uuid, club_name text, followed_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT f.club_id, c.name, f.created_at
    FROM public.club_follows f
    JOIN public.clubs c ON c.id = f.club_id AND c.deleted_at IS NULL
   WHERE f.auth_user_id = (SELECT auth.uid())
   ORDER BY c.name;
$$;
REVOKE ALL ON FUNCTION public.get_my_followed_clubs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_followed_clubs() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The alert claim (edge function only)
-- ---------------------------------------------------------------------------
-- Claims up to p_limit (show, follower) pairs whose alert is due and returns what the email needs. One statement, so
-- two overlapping runs cannot claim the same pair: the primary key decides, and only the row's inserter (or the one
-- run that takes over a stale, unsent claim) gets it back.
CREATE FUNCTION public.claim_club_follow_alerts(p_limit integer DEFAULT 100)
RETURNS TABLE (
  show_id uuid,
  show_name text,
  club_id uuid,
  club_name text,
  auth_user_id uuid,
  unsubscribe_token uuid,
  opens_at timestamptz,
  closes_at timestamptz,
  tz text,
  start_date date,
  end_date date
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due AS (
    SELECT s.id AS show_id, s.name AS show_name, s.club_id, c.name AS club_name, f.auth_user_id,
           f.unsubscribe_token, w.opens_at, w.closes_at, w.tz, s.start_date, s.end_date
      FROM public.shows s
      JOIN public.club_follow_settings st ON st.club_id = s.club_id AND st.enabled
      JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
      JOIN public.club_follows f ON f.club_id = s.club_id
      CROSS JOIN LATERAL private.show_entry_window(
        s.id, s.entry_open_date, s.entry_open_time, s.entry_close_date, s.entry_close_time) w
      LEFT JOIN public.notification_preferences np ON np.auth_user_id = f.auth_user_id
     WHERE s.deleted_at IS NULL
       -- The same statuses entries are taken in (request_entry_draw, submit): a show that is running or finished is
       -- not "open for entries" even while its configured window still is.
       AND s.status IN ('published', 'upcoming')
       AND s.online_entries_enabled IS TRUE
       AND w.opens_at IS NOT NULL
       AND w.opens_at <= now()
       AND w.opens_at > now() - interval '2 days'
       AND (w.closes_at IS NULL OR w.closes_at > now())
       AND f.created_at <= w.opens_at
       AND COALESCE(np.email_enabled, true)
       -- Already sent, out of retries, or claimed a moment ago: not due, and must not fill the limit below.
       AND NOT EXISTS (SELECT 1 FROM public.club_follow_alerts a
                        WHERE a.show_id = s.id AND a.auth_user_id = f.auth_user_id
                          AND (a.sent_at IS NOT NULL OR a.attempts >= 3
                               OR a.claimed_at >= now() - interval '15 minutes'))
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 500))
  ), claimed AS (
    INSERT INTO public.club_follow_alerts AS a (show_id, auth_user_id, club_id)
    SELECT d.show_id, d.auth_user_id, d.club_id FROM due d
    ON CONFLICT (show_id, auth_user_id) DO UPDATE
      SET claimed_at = now(), attempts = a.attempts + 1
      WHERE a.sent_at IS NULL AND a.claimed_at < now() - interval '15 minutes' AND a.attempts < 3
    RETURNING a.show_id, a.auth_user_id
  )
  SELECT d.show_id, d.show_name, d.club_id, d.club_name, d.auth_user_id, d.unsubscribe_token,
         d.opens_at, d.closes_at, d.tz, d.start_date, d.end_date
    FROM due d
    JOIN claimed k ON k.show_id = d.show_id AND k.auth_user_id = d.auth_user_id;
$$;
REVOKE ALL ON FUNCTION public.claim_club_follow_alerts(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_club_follow_alerts(integer) TO service_role;

CREATE FUNCTION public.finish_club_follow_alert(p_show_id uuid, p_auth_user_id uuid, p_sent boolean)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  -- A send that was not accepted keeps its claim (retried after the lease, up to 3 times); an accepted one is final.
  UPDATE public.club_follow_alerts a SET sent_at = now()
   WHERE a.show_id = p_show_id AND a.auth_user_id = p_auth_user_id AND p_sent AND a.sent_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.finish_club_follow_alert(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_club_follow_alert(uuid, uuid, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- Cron: every 10 minutes, one POST. Takes its credentials as ARGUMENTS so the stored command names the secrets
-- (audit_cron_vault_secrets can see them), the same shape as request_registry_deadline_reminders.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.request_club_follow_alerts(p_base_url text, p_secret text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF nullif(p_base_url, '') IS NULL OR nullif(p_secret, '') IS NULL THEN
    RAISE EXCEPTION 'Missing Vault secret: edge_function_base_url or packet_cron_secret';
  END IF;
  -- Nothing to do while no club has following on: no request, no edge function run.
  IF NOT EXISTS (SELECT 1 FROM public.club_follow_settings s WHERE s.enabled) THEN
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := p_base_url || '/send-club-follow-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || p_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.request_club_follow_alerts(text, text) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'club-follow-alerts';

DO $schedule$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'packet_cron_secret') THEN
    RAISE WARNING '%',
      'packet_cron_secret is not in Vault, so the club-follow-alerts cron was NOT scheduled. '
      'Create it, then re-run the cron.schedule call in 20261215051900_myk9_3069_club_follows.sql.';
    RETURN;
  END IF;
  PERFORM cron.schedule(
    'club-follow-alerts',
    '*/10 * * * *',
    $job$
    SELECT public.request_club_follow_alerts(
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url'),
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'packet_cron_secret')
    );
    $job$
  );
END
$schedule$;

COMMIT;
