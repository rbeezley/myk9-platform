-- MYK9-3917: a site-wide brake on wrong access codes, on top of the MYK9-3439 per-device and
-- per-network limits. Codes stay the length they are.
--
-- * Brake: per role letter (a, j, s, e), at most 300 wrong codes in 24 hours across every
--   network. A lift does not take a wrong code off this count.
-- * While a letter's brake is on, a code with that letter is refused unchecked, unless the
--   network is known. Nothing changes for phones already signed in.
-- * Known network: in the last 48 hours, for a show of an approved club, either one of the
--   first 10 networks where an admin, judge or steward code was entered correctly, or a network
--   the show's secretary opened with "Allow sign-ins on this connection"; and fewer than 20
--   unforgiven wrong codes of its own in 24 hours, counted from its latest opening.
-- * Opening a network counts as a lift: against the show's 3 a day and the network's 3 a day.
-- * The secretary sees the brake beside the MYK9-3439 pause (whose status and lift are
--   unchanged) and has a separate action that only opens their own connection.

BEGIN;

CREATE INDEX IF NOT EXISTS login_attempts_letter_failed_idx
  ON public.login_attempts (passcode_prefix, created_at DESC)
  WHERE NOT success;

-- Seconds until this letter's brake is off; 0 when it is off, or the letter names no role.
CREATE OR REPLACE FUNCTION public._passcode_brake_wait(p_letter text)
RETURNS int
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now constant timestamptz := pg_catalog.clock_timestamp();
  v_window constant interval := interval '24 hours';
  v_limit constant int := 300;
  v_at timestamptz;
BEGIN
  IF p_letter IS NULL OR p_letter NOT IN ('a', 'j', 's', 'e') THEN
    RETURN 0;
  END IF;

  SELECT a.created_at INTO v_at
    FROM public.login_attempts a
   WHERE a.passcode_prefix = p_letter
     AND NOT a.success
     AND a.created_at > v_now - v_window
   ORDER BY a.created_at DESC
  OFFSET v_limit - 1
   LIMIT 1;

  IF v_at IS NULL THEN
    RETURN 0;
  END IF;
  RETURN greatest(pg_catalog.ceil(extract(epoch FROM v_at + v_window - v_now))::int, 1);
END
$$;

REVOKE ALL ON FUNCTION public._passcode_brake_wait(text) FROM PUBLIC, anon, authenticated;

-- Seconds until every role letter's brake is off.
CREATE OR REPLACE FUNCTION public._passcode_any_brake_wait()
RETURNS int
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.max(public._passcode_brake_wait(l.letter))
    FROM (VALUES ('a'), ('j'), ('s'), ('e')) AS l(letter)
$$;

REVOKE ALL ON FUNCTION public._passcode_any_brake_wait() FROM PUBLIC, anon, authenticated;

-- A network the brake lets through. See the header for the rule.
CREATE OR REPLACE FUNCTION public._passcode_network_known(p_network text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(nullif(p_network, ''), 'unknown') <> 'unknown'
     AND (SELECT pg_catalog.count(*)
            FROM public.login_attempts f
           WHERE f.ip_address = p_network
             AND NOT f.success
             AND f.cleared_at IS NULL
             AND f.created_at > greatest(
               pg_catalog.now() - interval '24 hours',
               (SELECT pg_catalog.max(o.created_at)
                  FROM public.login_attempts o
                 WHERE o.ip_address = p_network
                   AND o.success
                   AND o.passcode_prefix IS NULL
                   AND o.cleared_by IS NOT NULL)
             )) < 20
     AND EXISTS (
       SELECT 1
         FROM public.login_attempts s
         JOIN public.shows sh ON sh.id = s.license_key AND sh.deleted_at IS NULL
         JOIN public.clubs c
           ON c.id = sh.club_id AND c.deleted_at IS NULL AND c.authorized_at IS NOT NULL
        WHERE s.ip_address = p_network
          AND s.success
          AND s.created_at > pg_catalog.now() - interval '48 hours'
          AND (
            -- Opened by the show's secretary (open_passcode_connection).
            (s.passcode_prefix IS NULL AND s.cleared_by IS NOT NULL
               AND s.cleared_show_id = s.license_key)
            OR (
              s.passcode_prefix IN ('a', 'j', 's')
              AND p_network IN (
                SELECT t.ip_address
                  FROM public.login_attempts t
                 WHERE t.license_key = s.license_key
                   AND t.ip_address <> 'unknown'
                   AND t.success
                   AND t.passcode_prefix IN ('a', 'j', 's')
                   AND t.created_at > pg_catalog.now() - interval '48 hours'
                 GROUP BY t.ip_address
                 ORDER BY pg_catalog.min(t.created_at), t.ip_address
                 LIMIT 10
              )
            )
          )
     )
$$;

REVOKE ALL ON FUNCTION public._passcode_network_known(text) FROM PUBLIC, anon, authenticated;

-- Whether a secretary's lift may open this network: it is identified, and like any network it
-- has had fewer than 3 lifts in 24 hours.
CREATE OR REPLACE FUNCTION public._passcode_can_open(p_network text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(nullif(p_network, ''), 'unknown') <> 'unknown'
     AND (SELECT pg_catalog.count(DISTINCT a.cleared_at)
            FROM public.login_attempts a
           WHERE a.ip_address = p_network
             AND a.cleared_at > pg_catalog.now() - interval '24 hours') < 3
$$;

REVOKE ALL ON FUNCTION public._passcode_can_open(text) FROM PUBLIC, anon, authenticated;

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
  v_code text;
  v_letter text;
  v_brake int;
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

  -- MYK9-3917: the site-wide brake. Checked and recorded under one lock per letter, so
  -- simultaneous tries from many networks cannot all slip under the limit.
  -- One canonical form for the brake, the check and the record. Codes are letters and digits
  -- only; anything else (including text _hash_passcode's bytea cast would reinterpret) is
  -- recorded as a wrong code and never checked.
  v_code := pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')));
  IF v_code !~ '^[a-z0-9]+$' THEN
    v_code := NULL;
  END IF;
  v_letter := coalesce(pg_catalog.left(v_code, 1), '');
  IF v_letter IN ('a', 'j', 's', 'e') AND NOT public._passcode_network_known(p_network) THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('passcode_brake:' || v_letter, 0)
    );
    v_brake := public._passcode_brake_wait(v_letter);
    IF v_brake > 0 THEN
      RETURN QUERY SELECT
        'blocked'::text, NULL::uuid, NULL::text, NULL::timestamptz, NULL::uuid,
        'platform'::text, v_brake, 0;
      RETURN;
    END IF;
  END IF;

  IF v_code IS NOT NULL THEN
    SELECT * INTO v_match FROM public.validate_passcode(v_code);
  ELSE
    SELECT NULL::uuid AS show_id, NULL::text AS role, NULL::timestamptz AS passcode_generation,
           NULL::uuid AS person_id
      INTO v_match;
  END IF;

  -- clock_timestamp, so attempts made in one transaction keep their order.
  INSERT INTO public.login_attempts (
    ip_address, success, passcode_prefix, license_key, user_agent, device_id, created_at
  ) VALUES (
    p_network,
    v_match.show_id IS NOT NULL,
    nullif(v_letter, ''),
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

-- MYK9-3439's networks a lift reaches, unchanged except that an opening (a success row with a
-- cleared_by, written only by open_passcode_connection) is not a sign-in to the show.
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
     AND a.cleared_by IS NULL
     AND a.created_at > pg_catalog.now() - interval '48 hours'
$$;

REVOKE ALL ON FUNCTION public._passcode_show_networks(uuid, text)
  FROM PUBLIC, anon, authenticated;

-- The secretary's view of the brake, separate from the MYK9-3439 pause status and lift, which are
-- unchanged. brake_on: the brake is on and this network is not known. can_open: an opening of
-- this network would be allowed now (identified, fewer than 3 lifts on it and on the show today).
CREATE OR REPLACE FUNCTION public.passcode_brake_status(p_show_id uuid, p_network text)
RETURNS TABLE (brake_on boolean, retry_after_seconds int, can_open boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH brake AS (
    SELECT CASE
             WHEN public._passcode_network_known(p_network) THEN 0
             ELSE public._passcode_any_brake_wait()
           END AS seconds
  )
  SELECT brake.seconds > 0,
         brake.seconds,
         brake.seconds > 0
           AND public._passcode_can_open(p_network)
           AND (SELECT pg_catalog.count(DISTINCT a.cleared_at)
                  FROM public.login_attempts a
                 WHERE a.cleared_show_id = p_show_id
                   AND a.cleared_at > pg_catalog.now() - interval '24 hours') < 3
    FROM brake
$$;

REVOKE ALL ON FUNCTION public.passcode_brake_status(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.passcode_brake_status(uuid, text) TO service_role;

-- Opens the secretary's own network for this show while the brake is on. Returns 'opened',
-- 'opened_paused' (opened, but the network is still paused for its own wrong codes, MYK9-3439),
-- 'not_needed' (no brake here, or the network is already known) or 'limit_reached'. Spends one
-- of the show's and the network's 3 daily lifts, and does nothing else. The caller must have
-- passed can_manage_passcode_pause (checked by the edge function with the user's token).
CREATE OR REPLACE FUNCTION public.open_passcode_connection(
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
  -- The lift lock, so the daily limits hold across lifts and openings.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('passcode_lift', 0)
  );

  SELECT * INTO v_status FROM public.passcode_brake_status(p_show_id, p_network);
  IF NOT v_status.brake_on THEN
    RETURN 'not_needed';
  END IF;
  IF NOT v_status.can_open THEN
    RETURN 'limit_reached';
  END IF;

  -- The opening: a success row with no code letter, naming who opened it. The network's own
  -- count of wrong codes starts again from here (_passcode_network_known).
  v_at := pg_catalog.clock_timestamp();
  INSERT INTO public.login_attempts (
    ip_address, success, passcode_prefix, license_key, user_agent, created_at,
    cleared_at, cleared_by, cleared_show_id
  ) VALUES (
    p_network, true, NULL, p_show_id, 'opened by show manager', v_at,
    v_at, p_user_id, p_show_id
  );
  IF (SELECT w.network_seconds FROM public._passcode_wait(p_network, NULL) w) > 0 THEN
    RETURN 'opened_paused';
  END IF;
  RETURN 'opened';
END
$$;

REVOKE ALL ON FUNCTION public.open_passcode_connection(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_passcode_connection(uuid, text, uuid) TO service_role;

COMMIT;
