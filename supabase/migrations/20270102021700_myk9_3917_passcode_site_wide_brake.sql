-- MYK9-3917: a site-wide brake on wrong access codes, on top of the MYK9-3439 per-device and
-- per-network limits. Codes stay the length they are.
--
-- * Brake: per role letter (a, j, s, e), at most 300 wrong codes in 24 hours across every
--   network. A lift does not take a wrong code off this count.
-- * While a letter's brake is on, a code with that letter is refused unchecked, unless the
--   network is known. Nothing changes for phones already signed in.
-- * Known network: in the last 48 hours, one of the first 10 networks where an admin, judge or
--   steward code of an approved club's show was entered correctly, with fewer than 20
--   unforgiven wrong codes of its own in 24 hours.
-- * The MYK9-3439 pause status and lift are unchanged. The secretary's notice also reads
--   passcode_brake_status to say when the brake applies to their connection.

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
             AND f.created_at > pg_catalog.now() - interval '24 hours') < 20
     AND EXISTS (
       SELECT 1
         FROM public.login_attempts s
         JOIN public.shows sh ON sh.id = s.license_key AND sh.deleted_at IS NULL
         JOIN public.clubs c
           ON c.id = sh.club_id AND c.deleted_at IS NULL AND c.authorized_at IS NOT NULL
        WHERE s.ip_address = p_network
          AND s.success
          AND s.created_at > pg_catalog.now() - interval '48 hours'
          AND s.passcode_prefix IN ('a', 'j', 's')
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
$$;

REVOKE ALL ON FUNCTION public._passcode_network_known(text) FROM PUBLIC, anon, authenticated;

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

-- The secretary's view of the brake. brake_on: the brake is on and this network is not known, so
-- codes with a braked letter are refused here until retry_after_seconds. brake_active: the brake
-- is on for some letter anywhere, so new connections may be refused.
CREATE OR REPLACE FUNCTION public.passcode_brake_status(p_network text)
RETURNS TABLE (brake_on boolean, retry_after_seconds int, brake_active boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH active AS (
    SELECT public._passcode_any_brake_wait() AS seconds
  ), brake AS (
    SELECT CASE
             WHEN active.seconds = 0 OR public._passcode_network_known(p_network) THEN 0
             ELSE active.seconds
           END AS seconds,
           active.seconds > 0 AS active
      FROM active
  )
  SELECT brake.seconds > 0, brake.seconds, brake.active FROM brake
$$;

REVOKE ALL ON FUNCTION public.passcode_brake_status(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.passcode_brake_status(text) TO service_role;

COMMIT;
