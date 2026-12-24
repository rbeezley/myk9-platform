-- MYK9-3439 behavioral contract: passcode sign-in limits per device and per network, and the
-- secretary override. All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1.

BEGIN;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES ('00000000-0000-0000-0000-000000343901', 'MYK9-3439 Club', now()),
       ('00000000-0000-0000-0000-000000343902', 'MYK9-3439 Pending Club', NULL);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000000343911', 'MYK9-3439', 'Secretary', 'myk9-3439-sec@example.test');

INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('00000000-0000-0000-0000-000000343921', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'myk9-3439-sec@example.test');

UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000000343921'
 WHERE id = '00000000-0000-0000-0000-000000343911';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000343911', r.id, c.id, true,
       '00000000-0000-0000-0000-000000343921'
  FROM public.roles r
 CROSS JOIN (VALUES ('00000000-0000-0000-0000-000000343901'::uuid),
                    ('00000000-0000-0000-0000-000000343902'::uuid)) AS c(id)
 WHERE r.name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000343931', 'MYK9-3439 Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000000343901', 'published'),
       ('00000000-0000-0000-0000-000000343932', 'MYK9-3439 Pending Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000000343902', 'draft');

INSERT INTO public.show_passcodes (show_id, role, passcode_hash)
VALUES ('00000000-0000-0000-0000-000000343931', 'steward', public._hash_passcode('s3439'))
ON CONFLICT (show_id, role) WHERE role <> 'judge'
DO UPDATE SET passcode_hash = excluded.passcode_hash;

CREATE FUNCTION pg_temp.try_code(p_code text, p_network text, p_device text)
RETURNS text LANGUAGE sql AS $$
  SELECT outcome || coalesce(':' || blocked_scope, '')
    FROM public.attempt_passcode_sign_in(p_code, p_network, p_device, 'test')
$$;

CREATE FUNCTION pg_temp.expect(p_label text, p_got text, p_want text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN
    RAISE EXCEPTION '%: expected %, got %', p_label, p_want, p_got;
  END IF;
END
$$;

-- Device rule: five wrong codes pause that device only; refused tries are not recorded.
DO $$
DECLARE
  i int;
  v_wait int;
BEGIN
  FOR i IN 1..5 LOOP
    PERFORM pg_temp.expect('wrong code ' || i, pg_temp.try_code('nope1', 'net-a', 'dev-1'), 'invalid');
  END LOOP;
  PERFORM pg_temp.expect('sixth try', pg_temp.try_code('s3439', 'net-a', 'dev-1'), 'blocked:device');
  PERFORM pg_temp.try_code('nope1', 'net-a', 'dev-1');
  PERFORM pg_temp.expect('refused tries unrecorded',
    (SELECT count(*)::text FROM public.login_attempts WHERE ip_address = 'net-a'), '5');
  SELECT retry_after_seconds INTO v_wait
    FROM public.attempt_passcode_sign_in('s3439', 'net-a', 'dev-1', 'test');
  IF v_wait NOT BETWEEN 890 AND 900 THEN
    RAISE EXCEPTION 'device wait should be about 15 minutes, got %', v_wait;
  END IF;
  PERFORM pg_temp.expect('second device', pg_temp.try_code('s3439', 'net-a', 'dev-2'), 'ok');

  -- A correct code clears that device's count.
  FOR i IN 1..4 LOOP
    PERFORM pg_temp.try_code('nope1', 'net-b', 'dev-3');
  END LOOP;
  PERFORM pg_temp.expect('correct code', pg_temp.try_code('s3439', 'net-b', 'dev-3'), 'ok');
  FOR i IN 1..5 LOOP
    PERFORM pg_temp.expect('after reset ' || i, pg_temp.try_code('nope1', 'net-b', 'dev-3'), 'invalid');
  END LOOP;

  -- The wait is over once the failures leave the window.
  UPDATE public.login_attempts SET created_at = created_at - interval '16 minutes'
   WHERE ip_address = 'net-a';
  PERFORM pg_temp.expect('after the window', pg_temp.try_code('s3439', 'net-a', 'dev-1'), 'ok');
END
$$;

-- Network rule: 30 in 15 minutes whatever the device, and 150 in 24 hours.
DO $$
DECLARE
  i int;
BEGIN
  PERFORM pg_temp.expect('venue signs in', pg_temp.try_code('s3439', 'net-c', 'dev-ok'), 'ok');
  FOR i IN 1..30 LOOP
    PERFORM pg_temp.expect('network wrong ' || i, pg_temp.try_code('nope1', 'net-c', 'd' || i), 'invalid');
  END LOOP;
  PERFORM pg_temp.expect('network paused', pg_temp.try_code('s3439', 'net-c', 'fresh'), 'blocked:network');
  PERFORM pg_temp.expect('no device id', pg_temp.try_code('s3439', 'net-c', NULL), 'blocked:network');
  PERFORM pg_temp.expect('other network', pg_temp.try_code('s3439', 'net-d', 'fresh'), 'ok');

  INSERT INTO public.login_attempts (ip_address, success, created_at)
  SELECT 'net-e', false, now() - interval '2 hours' FROM generate_series(1, 150);
  PERFORM pg_temp.expect('daily limit', pg_temp.try_code('s3439', 'net-e', 'fresh'), 'blocked:network');

  -- What is left counts the daily limit too.
  INSERT INTO public.login_attempts (ip_address, success, created_at)
  SELECT 'net-g', false, now() - interval '2 hours' FROM generate_series(1, 148);
  PERFORM pg_temp.expect('left today',
    (SELECT remaining_attempts::text
       FROM public.attempt_passcode_sign_in('nope1', 'net-g', 'fresh', 'test')), '1');
END
$$;

-- Override: status, lift, and what a lift grants.
DO $$
DECLARE
  v_show constant uuid := '00000000-0000-0000-0000-000000343931';
  v_user constant uuid := '00000000-0000-0000-0000-000000343921';
  v_status record;
  v_round int;
  i int;
BEGIN
  SELECT * INTO v_status FROM public.passcode_pause_status(v_show, NULL);
  IF NOT v_status.paused OR v_status.lifts_left <> 3 THEN
    RAISE EXCEPTION 'show should see its venue network paused with 3 lifts, got %', v_status;
  END IF;
  -- net-e never signed in to this show: it is reached only as the secretary's own network.
  PERFORM pg_temp.expect('lift', public.lift_passcode_pause(v_show, 'net-e', v_user), 'lifted');
  PERFORM pg_temp.expect('venue open again', pg_temp.try_code('s3439', 'net-c', 'fresh'), 'ok');
  PERFORM pg_temp.expect('own network open', pg_temp.try_code('s3439', 'net-e', 'fresh'), 'ok');
  PERFORM pg_temp.expect('nothing to lift',
    public.lift_passcode_pause(v_show, 'net-e', v_user), 'not_paused');

  -- A lift grants 30 more, not a fresh 150.
  FOR i IN 1..30 LOOP
    PERFORM pg_temp.expect('after lift ' || i, pg_temp.try_code('nope1', 'net-e', 'x' || i), 'invalid');
  END LOOP;
  UPDATE public.login_attempts SET created_at = created_at - interval '16 minutes'
   WHERE ip_address = 'net-e';
  PERFORM pg_temp.expect('daily limit after lift',
    pg_temp.try_code('s3439', 'net-e', 'fresh'), 'blocked:network');

  FOR v_round IN 2..3 LOOP
    PERFORM pg_temp.expect('lift ' || v_round,
      public.lift_passcode_pause(v_show, 'net-e', v_user), 'lifted');
    FOR i IN 1..30 LOOP
      PERFORM pg_temp.try_code('nope1', 'net-e', 'r' || v_round || '-' || i);
    END LOOP;
  END LOOP;
  PERFORM pg_temp.expect('fourth lift',
    public.lift_passcode_pause(v_show, 'net-e', v_user), 'limit_reached');
END
$$;

-- A lift touches only paused networks, and the allowance is per show and per network.
DO $$
DECLARE
  v_show constant uuid := '00000000-0000-0000-0000-000000343933';
  v_user constant uuid := '00000000-0000-0000-0000-000000343921';
  v_status record;
  i int;
BEGIN
  INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
  VALUES (v_show, 'MYK9-3439 Second Show', 'AKC', current_date, current_date + 1,
          '00000000-0000-0000-0000-000000343901', 'published');
  -- A network that signed in to this show and has a few failures, but is not paused.
  INSERT INTO public.login_attempts (ip_address, success, license_key)
  VALUES ('net-quiet', true, v_show);
  PERFORM pg_temp.try_code('nope1', 'net-quiet', 'dev-q');
  FOR i IN 1..5 LOOP
    PERFORM pg_temp.try_code('nope1', 'net-f', 'dev-f');
  END LOOP;

  SELECT * INTO v_status FROM public.passcode_pause_status(v_show, 'net-f');
  IF v_status.paused OR v_status.lifts_left <> 3 THEN
    RAISE EXCEPTION 'one paused device is no pause, another show''s lifts not counted: got %',
      v_status;
  END IF;
  PERFORM pg_temp.expect('device only',
    public.lift_passcode_pause(v_show, 'net-f', v_user), 'not_paused');

  FOR i IN 1..30 LOOP
    PERFORM pg_temp.try_code('nope1', 'net-h', 'h' || i);
  END LOOP;
  PERFORM pg_temp.expect('network lift',
    public.lift_passcode_pause(v_show, 'net-h', v_user), 'lifted');
  PERFORM pg_temp.expect('unpaused network untouched',
    (SELECT count(*)::text FROM public.login_attempts
      WHERE ip_address = 'net-quiet' AND cleared_at IS NOT NULL), '0');

  -- net-e has had its 3 lifts, so no show can lift it again today.
  SELECT * INTO v_status FROM public.passcode_pause_status(v_show, 'net-e');
  IF NOT v_status.paused OR v_status.lifts_left <> 0 THEN
    RAISE EXCEPTION 'a used-up network is not liftable: got %', v_status;
  END IF;
  PERFORM pg_temp.expect('used-up network',
    public.lift_passcode_pause(v_show, 'net-e', v_user), 'limit_reached');
END
$$;

-- Who may use the override.
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000343921","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF NOT public.can_manage_passcode_pause('00000000-0000-0000-0000-000000343931') THEN
    RAISE EXCEPTION 'secretary of an approved club may use the override';
  END IF;
  IF public.can_manage_passcode_pause('00000000-0000-0000-0000-000000343932') THEN
    RAISE EXCEPTION 'a pending club may not use the override';
  END IF;
  BEGIN
    PERFORM public.lift_passcode_pause('00000000-0000-0000-0000-000000343931', 'net-c',
      '00000000-0000-0000-0000-000000343921');
    RAISE EXCEPTION 'clients must not call lift_passcode_pause';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.attempt_passcode_sign_in('s3439', 'net-z');
    RAISE EXCEPTION 'clients must not call attempt_passcode_sign_in';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;
RESET ROLE;

ROLLBACK;
