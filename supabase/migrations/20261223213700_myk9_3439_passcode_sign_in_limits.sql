-- MYK9-3439: passcode sign-in limits per device and per network, with a secretary override.
--
-- * The count, the code check and the record happen in one function under a per-network lock.
-- * A refused request is not recorded, so trying again does not extend the wait.
-- * Device: 5 wrong codes in 15 minutes. A correct code clears that device's count.
-- * Network: 30 wrong codes in 15 minutes and 150 in 24 hours.
-- * A secretary of an approved club can lift a pause, 3 times a day per show and per network.
--   A lift restarts the 15-minute counts and raises that network's daily limit by 30.
--
-- check_login_rate_limit / record_login_attempt are unchanged (send-email uses the former).

BEGIN;

ALTER TABLE public.login_attempts
  ADD COLUMN IF NOT EXISTS device_id text,
  ADD COLUMN IF NOT EXISTS cleared_at timestamptz,
  ADD COLUMN IF NOT EXISTS cleared_by uuid,
  ADD COLUMN IF NOT EXISTS cleared_show_id uuid;

CREATE INDEX IF NOT EXISTS login_attempts_show_success_idx
  ON public.login_attempts (license_key, created_at DESC)
  WHERE success;

-- Seconds until this network (and device, when given) may try again; 0 when it may now.
-- Each limit lifts when its limit-th newest counted failure leaves the window.
CREATE OR REPLACE FUNCTION public._passcode_wait(p_network text, p_device_id text)
RETURNS TABLE (network_seconds int, device_seconds int, device_failures int, network_left int)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now constant timestamptz := pg_catalog.clock_timestamp();
  v_short constant interval := interval '15 minutes';
  v_long constant interval := interval '24 hours';
  v_device_limit constant int := 5;
  v_network_short_limit constant int := 30;
  v_network_long_limit int := 150;
  v_at timestamptz;
  v_device_since timestamptz;
  v_short_count int;
  v_day_count int;
BEGIN
  network_seconds := 0;
  device_seconds := 0;
  device_failures := 0;

  SELECT v_network_long_limit
           + v_network_short_limit * pg_catalog.count(DISTINCT a.cleared_at)::int
    INTO v_network_long_limit
    FROM public.login_attempts a
   WHERE a.ip_address = p_network
     AND a.cleared_at > v_now - v_long;

  SELECT pg_catalog.count(*)::int INTO v_short_count
    FROM public.login_attempts a
   WHERE a.ip_address = p_network AND NOT a.success AND a.cleared_at IS NULL
     AND a.created_at > v_now - v_short;

  SELECT a.created_at INTO v_at
    FROM public.login_attempts a
   WHERE a.ip_address = p_network AND NOT a.success AND a.cleared_at IS NULL
     AND a.created_at > v_now - v_short
   ORDER BY a.created_at DESC
  OFFSET v_network_short_limit - 1
   LIMIT 1;
  IF v_at IS NOT NULL THEN
    network_seconds := pg_catalog.ceil(extract(epoch FROM v_at + v_short - v_now))::int;
  END IF;

  -- The daily count includes lifted failures; the raised limit is what a lift grants.
  SELECT pg_catalog.count(*)::int INTO v_day_count
    FROM public.login_attempts a
   WHERE a.ip_address = p_network AND NOT a.success
     AND a.created_at > v_now - v_long;
  -- Wrong codes this network has left before the nearer of its two limits.
  network_left := greatest(
    least(v_network_short_limit - v_short_count, v_network_long_limit - v_day_count), 0
  );

  SELECT a.created_at INTO v_at
    FROM public.login_attempts a
   WHERE a.ip_address = p_network AND NOT a.success
     AND a.created_at > v_now - v_long
   ORDER BY a.created_at DESC
  OFFSET v_network_long_limit - 1
   LIMIT 1;
  IF FOUND THEN
    network_seconds := greatest(
      network_seconds, pg_catalog.ceil(extract(epoch FROM v_at + v_long - v_now))::int
    );
  END IF;

  -- Counted per network on purpose. The caller chooses the device id, so this rule is not the
  -- guessing brake; it keeps one phone's typos from using up what its network shares.
  IF p_device_id IS NOT NULL THEN
    SELECT pg_catalog.max(a.created_at) INTO v_device_since
      FROM public.login_attempts a
     WHERE a.ip_address = p_network AND a.device_id = p_device_id AND a.success
       AND a.created_at > v_now - v_short;
    v_device_since := greatest(coalesce(v_device_since, v_now - v_short), v_now - v_short);

    SELECT pg_catalog.count(*)::int INTO device_failures
      FROM public.login_attempts a
     WHERE a.ip_address = p_network AND a.device_id = p_device_id AND NOT a.success
       AND a.cleared_at IS NULL AND a.created_at > v_device_since;

    SELECT a.created_at INTO v_at
      FROM public.login_attempts a
     WHERE a.ip_address = p_network AND a.device_id = p_device_id AND NOT a.success
       AND a.cleared_at IS NULL AND a.created_at > v_device_since
     ORDER BY a.created_at DESC
    OFFSET v_device_limit - 1
     LIMIT 1;
    IF FOUND THEN
      device_seconds := pg_catalog.ceil(extract(epoch FROM v_at + v_short - v_now))::int;
    END IF;
  END IF;

  RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION public._passcode_wait(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.attempt_passcode_sign_in(
  p_code text,
  p_network text,
  p_device_id text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS TABLE (
  outcome text,
  show_id uuid,
  role text,
  passcode_generation timestamptz,
  person_id uuid,
  blocked_scope text,
  retry_after_seconds int,
  remaining_attempts int
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_wait record;
  v_match record;
BEGIN
  IF nullif(p_network, '') IS NULL THEN
    RAISE EXCEPTION 'p_network is required' USING errcode = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('passcode_sign_in:' || p_network, 0)
  );

  SELECT * INTO v_wait FROM public._passcode_wait(p_network, p_device_id);

  IF v_wait.network_seconds > 0 OR v_wait.device_seconds > 0 THEN
    RETURN QUERY SELECT
      'blocked'::text, NULL::uuid, NULL::text, NULL::timestamptz, NULL::uuid,
      CASE WHEN v_wait.network_seconds > 0 THEN 'network' ELSE 'device' END,
      greatest(v_wait.network_seconds, v_wait.device_seconds),
      0;
    RETURN;
  END IF;

  SELECT * INTO v_match FROM public.validate_passcode(p_code);

  -- clock_timestamp, so attempts made in one transaction keep their order.
  INSERT INTO public.login_attempts (
    ip_address, success, passcode_prefix, license_key, user_agent, device_id, created_at
  ) VALUES (
    p_network,
    v_match.show_id IS NOT NULL,
    pg_catalog.lower(pg_catalog.left(p_code, 1)),
    v_match.show_id,
    p_user_agent,
    p_device_id,
    pg_catalog.clock_timestamp()
  );

  IF v_match.show_id IS NOT NULL THEN
    RETURN QUERY SELECT
      'ok'::text, v_match.show_id, v_match.role, v_match.passcode_generation, v_match.person_id,
      NULL::text, 0, 5;
    RETURN;
  END IF;

  RETURN QUERY SELECT
    'invalid'::text, NULL::uuid, NULL::text, NULL::timestamptz, NULL::uuid,
    NULL::text, 0,
    greatest(
      least(
        CASE WHEN p_device_id IS NULL THEN 30 ELSE 5 - (v_wait.device_failures + 1) END,
        v_wait.network_left - 1
      ),
      0
    );
END
$$;

REVOKE ALL ON FUNCTION public.attempt_passcode_sign_in(text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attempt_passcode_sign_in(text, text, text, text) TO service_role;

-- Who may see and lift a pause: the show's code managers, on an approved club. Called with the
-- caller's own token.
CREATE OR REPLACE FUNCTION public.can_manage_passcode_pause(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) IS FALSE
     AND public._can_manage_show_passcodes(p_show_id)
     AND EXISTS (
       SELECT 1
         FROM public.shows s
         JOIN public.clubs c ON c.id = s.club_id
        WHERE s.id = p_show_id
          AND s.deleted_at IS NULL
          AND c.deleted_at IS NULL
          AND c.authorized_at IS NOT NULL
     )
$$;

REVOKE ALL ON FUNCTION public.can_manage_passcode_pause(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_passcode_pause(uuid) TO authenticated;

-- The networks a secretary's override reaches: their own, and those that signed in to this
-- show in the last 48 hours.
CREATE OR REPLACE FUNCTION public._passcode_show_networks(p_show_id uuid, p_network text)
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_network WHERE nullif(p_network, '') IS NOT NULL
  UNION
  SELECT a.ip_address
    FROM public.login_attempts a
   WHERE a.license_key = p_show_id
     AND a.success
     AND a.created_at > pg_catalog.now() - interval '48 hours'
$$;

REVOKE ALL ON FUNCTION public._passcode_show_networks(uuid, text)
  FROM PUBLIC, anon, authenticated;

-- What is paused for this show: a whole network (device_id NULL) or one device on it. A network
-- that has had 3 lifts in 24 hours is paused but no longer liftable.
CREATE OR REPLACE FUNCTION public._passcode_paused(p_show_id uuid, p_network text)
RETURNS TABLE (network text, device_id text, seconds int, liftable boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT n.network,
         d.device_id,
         CASE WHEN d.device_id IS NULL THEN w.network_seconds ELSE w.device_seconds END,
         (SELECT pg_catalog.count(DISTINCT a.cleared_at)
            FROM public.login_attempts a
           WHERE a.ip_address = n.network
             AND a.cleared_at > pg_catalog.now() - interval '24 hours') < 3
    FROM public._passcode_show_networks(p_show_id, p_network) AS n(network)
    CROSS JOIN LATERAL (
      SELECT NULL::text AS device_id
      UNION
      SELECT a.device_id
        FROM public.login_attempts a
       WHERE a.ip_address = n.network AND NOT a.success AND a.cleared_at IS NULL
         AND a.device_id IS NOT NULL
         AND a.created_at > pg_catalog.clock_timestamp() - interval '15 minutes'
    ) d
    CROSS JOIN LATERAL public._passcode_wait(n.network, d.device_id) w
   WHERE CASE WHEN d.device_id IS NULL THEN w.network_seconds ELSE w.device_seconds END > 0
$$;

REVOKE ALL ON FUNCTION public._passcode_paused(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.passcode_pause_status(p_show_id uuid, p_network text)
RETURNS TABLE (paused boolean, scope text, retry_after_seconds int, lifts_left int)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH p AS (
    SELECT * FROM public._passcode_paused(p_show_id, p_network)
  ), used AS (
    SELECT pg_catalog.count(DISTINCT a.cleared_at)::int AS lifts
      FROM public.login_attempts a
     WHERE a.cleared_show_id = p_show_id
       AND a.cleared_at > pg_catalog.now() - interval '24 hours'
  )
  SELECT pg_catalog.count(p.network) > 0,
         CASE
           WHEN pg_catalog.bool_or(p.network IS NOT NULL AND p.device_id IS NULL) THEN 'network'
           WHEN pg_catalog.count(p.network) > 0 THEN 'device'
         END,
         coalesce(pg_catalog.max(p.seconds), 0),
         CASE
           WHEN pg_catalog.count(p.network) > 0 AND NOT pg_catalog.bool_or(p.liftable) THEN 0
           ELSE greatest(3 - used.lifts, 0)
         END
    FROM used
    LEFT JOIN p ON true
   GROUP BY used.lifts
$$;

REVOKE ALL ON FUNCTION public.passcode_pause_status(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.passcode_pause_status(uuid, text) TO service_role;

-- Returns 'lifted', 'not_paused' or 'limit_reached'. The caller must have passed
-- can_manage_passcode_pause (checked by the edge function with the user's token).
CREATE OR REPLACE FUNCTION public.lift_passcode_pause(
  p_show_id uuid,
  p_network text,
  p_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status record;
  v_at timestamptz;
BEGIN
  -- One lift at a time, so the daily limit holds across shows sharing a network.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('passcode_lift', 0)
  );

  SELECT * INTO v_status FROM public.passcode_pause_status(p_show_id, p_network);
  IF NOT v_status.paused THEN
    RETURN 'not_paused';
  END IF;
  IF v_status.lifts_left <= 0 THEN
    RETURN 'limit_reached';
  END IF;

  v_at := pg_catalog.clock_timestamp();
  -- Only what is paused is cleared: every failure on a paused network, or one paused device's.
  WITH p AS MATERIALIZED (
    SELECT * FROM public._passcode_paused(p_show_id, p_network) q WHERE q.liftable
  )
  UPDATE public.login_attempts a
     SET cleared_at = v_at, cleared_by = p_user_id, cleared_show_id = p_show_id
   WHERE NOT a.success
     AND a.cleared_at IS NULL
     AND a.created_at > v_at - interval '24 hours'
     AND EXISTS (
       SELECT 1 FROM p
        WHERE p.network = a.ip_address
          AND (p.device_id IS NULL OR p.device_id = a.device_id)
     );

  RETURN 'lifted';
END
$$;

REVOKE ALL ON FUNCTION public.lift_passcode_pause(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lift_passcode_pause(uuid, text, uuid) TO service_role;

COMMIT;
