-- MYK9-3040: limits on reading an uploaded premium with a paid model.
--
-- One row per model call: 3 per account and 20 for the whole platform in 24 hours, and 10
-- successful readings per club in all. Only an approved club with no show may use it. The
-- caller (edge function extract-premium) has already checked that the account manages the club.
-- Nothing from the file is stored here.
--
-- Forward rollback (after removing the edge function):
--   SELECT cron.unschedule('prune-premium-import-attempts');
--   DROP FUNCTION public.prune_premium_import_attempts();
--   DROP FUNCTION public.reserve_premium_import(uuid, uuid);
--   DROP TABLE public.premium_import_attempts;
--   DELETE FROM private.person_merge_column_map WHERE table_name = 'premium_import_attempts';
--   Then restore private.person_merge_report_skips() as 20261208231900 created it.

BEGIN;

CREATE TABLE public.premium_import_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept when the account is deleted: the row is still a reading the club and platform paid for.
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'succeeded', 'failed'))
);

CREATE INDEX premium_import_attempts_user_idx
  ON public.premium_import_attempts (auth_user_id, attempted_at);
CREATE INDEX premium_import_attempts_club_idx
  ON public.premium_import_attempts (club_id);
CREATE INDEX premium_import_attempts_time_idx
  ON public.premium_import_attempts (attempted_at);

REVOKE ALL ON public.premium_import_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.premium_import_attempts TO service_role;

ALTER TABLE public.premium_import_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.premium_import_attempts FORCE ROW LEVEL SECURITY;

CREATE FUNCTION public.reserve_premium_import(p_auth_user_id uuid, p_club_id uuid)
RETURNS TABLE (attempt_id uuid, refusal text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_since timestamptz;
  v_id uuid;
BEGIN
  IF p_auth_user_id IS NULL OR p_club_id IS NULL THEN
    RAISE EXCEPTION 'auth user id and club id are required' USING ERRCODE = '22023';
  END IF;

  -- One lock for the feature: the platform total cannot be raced, and uploads are rare.
  PERFORM pg_advisory_xact_lock(hashtextextended('premium-import', 0));
  v_since := clock_timestamp() - interval '24 hours';

  IF NOT private.club_is_approved(p_club_id) THEN
    RETURN QUERY SELECT NULL::uuid, 'club_not_approved'::text;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.shows s WHERE s.club_id = p_club_id AND s.deleted_at IS NULL
  ) THEN
    RETURN QUERY SELECT NULL::uuid, 'club_has_shows'::text;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.premium_import_attempts a
      WHERE a.auth_user_id = p_auth_user_id AND a.attempted_at >= v_since) >= 3 THEN
    RETURN QUERY SELECT NULL::uuid, 'user_daily'::text;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.premium_import_attempts a
      WHERE a.attempted_at >= v_since) >= 20 THEN
    RETURN QUERY SELECT NULL::uuid, 'platform_daily'::text;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.premium_import_attempts a
      WHERE a.club_id = p_club_id
        AND (a.outcome = 'succeeded'
             -- A reading still running holds its place, or two at once would both fit.
             OR (a.outcome = 'pending'
                 AND a.attempted_at >= clock_timestamp() - interval '10 minutes'))) >= 10 THEN
    RETURN QUERY SELECT NULL::uuid, 'club_total'::text;
    RETURN;
  END IF;

  INSERT INTO public.premium_import_attempts (auth_user_id, club_id, attempted_at)
  VALUES (p_auth_user_id, p_club_id, clock_timestamp())
  RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, NULL::text;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_premium_import(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_premium_import(uuid, uuid) TO service_role;

-- Successful rows are the club's total, so only the others age out.
CREATE FUNCTION public.prune_premium_import_attempts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.premium_import_attempts
  WHERE outcome <> 'succeeded' AND attempted_at < now() - interval '48 hours';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_premium_import_attempts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_premium_import_attempts() TO service_role;

SELECT cron.schedule(
  'prune-premium-import-attempts',
  '25 4 * * *',
  $$ SELECT public.prune_premium_import_attempts(); $$
);

NOTIFY pgrst, 'reload schema';

COMMIT;

-- A person merge moves these with the sign-in, so the per-user limit follows the kept one
-- (as premium_generation_attempts does), and the undo report leaves quota counters out.
INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('premium_import_attempts', 'auth_user_id', 'sign_in', 'moves', 'so quota counts follow the kept sign-in')
ON CONFLICT (table_name, column_name) DO NOTHING;

CREATE OR REPLACE FUNCTION private.person_merge_report_skips()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT ARRAY['notifications', 'notification_queue', 'show_lifecycle_email_jobs',
               'premium_generation_attempts', 'announcement_reads', 'show_announcement_reads',
               'premium_import_attempts']
$$;

REVOKE ALL ON FUNCTION private.person_merge_report_skips() FROM PUBLIC, anon, authenticated;
