-- MYK9-3917 behavioral contract: the site-wide brake on wrong access codes, which networks it
-- lets through, and the secretary's way to open one. All fixtures roll back.
-- Run with psql -X -v ON_ERROR_STOP=1.

BEGIN;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES ('00000000-0000-0000-0000-000000391701', 'MYK9-3917 Club', now()),
       ('00000000-0000-0000-0000-000000391702', 'MYK9-3917 Pending Club', NULL);

INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('00000000-0000-0000-0000-000000391721', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'myk9-3917-sec@example.test');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000391731', 'MYK9-3917 Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000000391701', 'published'),
       ('00000000-0000-0000-0000-000000391732', 'MYK9-3917 Pending Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000000391702', 'draft');

INSERT INTO public.show_passcodes (show_id, role, passcode_hash)
VALUES ('00000000-0000-0000-0000-000000391731', 'admin', public._hash_passcode('a3917')),
       ('00000000-0000-0000-0000-000000391731', 'steward', public._hash_passcode('s3917'))
ON CONFLICT (show_id, role) WHERE role <> 'judge'
DO UPDATE SET passcode_hash = excluded.passcode_hash;

CREATE FUNCTION pg_temp.try_code(p_code text, p_network text)
RETURNS text LANGUAGE sql AS $$
  SELECT outcome || coalesce(':' || blocked_scope, '')
    FROM public.attempt_passcode_sign_in(p_code, p_network, NULL, 'test')
$$;

CREATE FUNCTION pg_temp.expect(p_label text, p_got text, p_want text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN
    RAISE EXCEPTION 'FAIL MYK9-3917 %: expected %, got %', p_label, p_want, p_got;
  END IF;
END
$$;

-- Wrong codes from 100 networks.
CREATE FUNCTION pg_temp.spread(p_letter text, p_count int, p_age interval)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.login_attempts (ip_address, success, passcode_prefix, created_at)
  SELECT 'spread-' || (g % 100), false, p_letter, now() - p_age
    FROM generate_series(1, p_count) AS g
$$;

DO $$
DECLARE
  v_show constant uuid := '00000000-0000-0000-0000-000000391731';
  v_pending constant uuid := '00000000-0000-0000-0000-000000391732';
  v_wait int;
  i int;
BEGIN
  -- Before anything is braked: the venue signs in with the steward code.
  PERFORM pg_temp.expect('venue signs in', pg_temp.try_code('s3917', 'net-venue'), 'ok');
  -- A network that signed in only with a pending club's code, and one only with an
  -- exhibitor code, are not known.
  INSERT INTO public.login_attempts (ip_address, success, passcode_prefix, license_key)
  VALUES ('net-pending', true, 's', v_pending),
         ('net-exhibitor', true, 'e', v_show);

  -- A show day's worth of typos does not brake: 299 wrong admin codes.
  PERFORM pg_temp.spread('a', 298, interval '1 hour');
  PERFORM pg_temp.expect('299th wrong code', pg_temp.try_code('a0000', 'net-new-1'), 'invalid');
  PERFORM pg_temp.expect('under the brake', pg_temp.try_code('a3917', 'net-new-2'), 'ok');

  -- The 300th trips it. A forgiven wrong code still counts.
  PERFORM pg_temp.expect('300th wrong code', pg_temp.try_code('a0000', 'net-new-3'), 'invalid');
  UPDATE public.login_attempts SET cleared_at = now()
   WHERE ip_address = 'net-new-3';

  -- A new network is refused, right code or not, and the wrong try is not recorded.
  PERFORM pg_temp.expect('right code, new network',
    pg_temp.try_code('a3917', 'net-new-4'), 'blocked:platform');
  PERFORM pg_temp.expect('leading space is the same code',
    pg_temp.try_code(' A3917', 'net-new-7'), 'blocked:platform');
  -- The same code written in another form is not a way around the brake, and is never checked.
  PERFORM pg_temp.expect('escaped form, braked letter',
    pg_temp.try_code('\x6133393137', 'net-new-8'), 'invalid');
  PERFORM pg_temp.expect('escaped form recorded as wrong',
    (SELECT (NOT success)::text FROM public.login_attempts WHERE ip_address = 'net-new-8'), 'true');
  PERFORM pg_temp.expect('wrong code, new network',
    pg_temp.try_code('a1111', 'net-new-5'), 'blocked:platform');
  PERFORM pg_temp.expect('refused tries unrecorded',
    (SELECT count(*)::text FROM public.login_attempts
      WHERE ip_address IN ('net-new-4', 'net-new-5')), '0');
  SELECT retry_after_seconds INTO v_wait
    FROM public.attempt_passcode_sign_in('a3917', 'net-new-4', NULL, 'test');
  IF v_wait NOT BETWEEN 82000 AND 82900 THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: wait should run to 24 hours after the oldest counted code, got %',
      v_wait;
  END IF;

  -- Other letters are not braked.
  PERFORM pg_temp.expect('steward code, new network',
    pg_temp.try_code('s3917', 'net-new-6'), 'ok');

  -- The venue network is known: its people still get in.
  PERFORM pg_temp.expect('venue, right code', pg_temp.try_code('a3917', 'net-venue'), 'ok');
  PERFORM pg_temp.expect('venue, typo', pg_temp.try_code('a1111', 'net-venue'), 'invalid');
  PERFORM pg_temp.expect('pending club network',
    pg_temp.try_code('a3917', 'net-pending'), 'blocked:platform');
  PERFORM pg_temp.expect('exhibitor-only network',
    pg_temp.try_code('a3917', 'net-exhibitor'), 'blocked:platform');
  PERFORM pg_temp.expect('no address is never known',
    pg_temp.try_code('a3917', 'unknown'), 'blocked:platform');

  -- A known network with 20 wrong codes of its own today is known no longer.
  FOR i IN 2..19 LOOP
    PERFORM pg_temp.try_code('n0000', 'net-venue');
  END LOOP;
  PERFORM pg_temp.expect('venue at 19', pg_temp.try_code('a3917', 'net-venue'), 'ok');
  PERFORM pg_temp.try_code('n0000', 'net-venue');
  PERFORM pg_temp.expect('venue at 20', pg_temp.try_code('a3917', 'net-venue'), 'blocked:platform');

  -- Staff sign-ins make at most 10 known networks per show.
  FOR i IN 1..10 LOOP
    INSERT INTO public.login_attempts (ip_address, success, passcode_prefix, license_key, created_at)
    VALUES ('net-early-' || i, true, 'j', v_show, now() - interval '50 minutes');
  END LOOP;
  PERFORM pg_temp.expect('tenth staff network',
    pg_temp.try_code('a3917', 'net-early-10'), 'ok');
  PERFORM pg_temp.expect('eleventh staff network',
    pg_temp.try_code('s3917', 'net-late'), 'ok');
  PERFORM pg_temp.expect('eleventh is not known',
    pg_temp.try_code('a3917', 'net-late'), 'blocked:platform');

  -- The brake lets go once the counted codes are a day old.
  UPDATE public.login_attempts SET created_at = created_at - interval '24 hours'
   WHERE passcode_prefix = 'a' AND NOT success;
  PERFORM pg_temp.expect('after a day', pg_temp.try_code('a3917', 'net-new-4'), 'ok');
END
$$;

-- The secretary sees the brake and can open their own network for the show. The MYK9-3439
-- pause status and lift are separate and unchanged.
DO $$
DECLARE
  v_show constant uuid := '00000000-0000-0000-0000-000000391731';
  v_user constant uuid := '00000000-0000-0000-0000-000000391721';
  v_brake record;
  v_pause record;
BEGIN
  PERFORM pg_temp.spread('a', 300, interval '2 hours');

  SELECT * INTO v_brake FROM public.passcode_brake_status(v_show, 'net-sec');
  IF NOT v_brake.brake_on OR NOT v_brake.can_open OR v_brake.retry_after_seconds < 3600 THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: secretary should see the brake and be able to open, got %',
      v_brake;
  END IF;
  SELECT * INTO v_pause FROM public.passcode_pause_status(v_show, 'net-sec');
  IF v_pause.paused OR v_pause.lifts_left <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: the brake is not a network pause, got %', v_pause;
  END IF;
  PERFORM pg_temp.expect('lift does not open',
    public.lift_passcode_pause(v_show, 'net-sec', v_user), 'not_paused');
  PERFORM pg_temp.expect('before opening', pg_temp.try_code('a3917', 'net-sec'), 'blocked:platform');

  PERFORM pg_temp.expect('open', public.open_passcode_connection(v_show, 'net-sec', v_user),
    'opened');
  PERFORM pg_temp.expect('opened network', pg_temp.try_code('a3917', 'net-sec'), 'ok');
  SELECT * INTO v_brake FROM public.passcode_brake_status(v_show, 'net-sec');
  IF v_brake.brake_on THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: an opened network is not braked, got %', v_brake;
  END IF;
  SELECT * INTO v_pause FROM public.passcode_pause_status(v_show, 'net-sec');
  IF v_pause.lifts_left <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: an opening uses one of the show''s lifts, got %', v_pause;
  END IF;
  PERFORM pg_temp.expect('nothing to open',
    public.open_passcode_connection(v_show, 'net-sec', v_user), 'not_needed');
  PERFORM pg_temp.expect('other networks still braked',
    pg_temp.try_code('a3917', 'net-other'), 'blocked:platform');

  -- An opening never forgives anything, even with another of the show's networks paused.
  INSERT INTO public.login_attempts (ip_address, success, passcode_prefix, created_at)
  SELECT 'net-early-1', false, 'n', now() FROM generate_series(1, 30);
  SELECT * INTO v_brake FROM public.passcode_brake_status(v_show, 'unknown');
  IF NOT v_brake.brake_on OR v_brake.can_open THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: no address cannot be opened, got %', v_brake;
  END IF;
  PERFORM pg_temp.expect('no address cannot be opened',
    public.open_passcode_connection(v_show, 'unknown', v_user), 'limit_reached');
  PERFORM pg_temp.expect('other network untouched',
    (SELECT count(*)::text FROM public.login_attempts
      WHERE ip_address = 'net-early-1' AND cleared_at IS NOT NULL), '0');

  -- A network with 3 lifts today cannot be opened.
  INSERT INTO public.login_attempts (ip_address, success, created_at, cleared_at)
  SELECT 'net-lifted', false, now() - interval '1 hour', now() - g * interval '1 minute'
    FROM generate_series(1, 3) AS g;
  PERFORM pg_temp.expect('network out of lifts',
    public.open_passcode_connection(v_show, 'net-lifted', v_user), 'limit_reached');

  -- Opening a network that ran out of wrong codes starts its count again, forgiving nothing.
  PERFORM pg_temp.expect('venue still braked', pg_temp.try_code('a3917', 'net-venue'),
    'blocked:platform');
  PERFORM pg_temp.expect('open venue', public.open_passcode_connection(v_show, 'net-venue', v_user),
    'opened');
  PERFORM pg_temp.expect('venue open again', pg_temp.try_code('a3917', 'net-venue'), 'ok');
  PERFORM pg_temp.expect('venue failures kept',
    (SELECT count(*)::text FROM public.login_attempts
      WHERE ip_address = 'net-venue' AND NOT success AND cleared_at IS NOT NULL), '0');


  -- A network paused for its own wrong codes is not opened (its pause is lifted first), and no
  -- lift is spent.
  INSERT INTO public.login_attempts (ip_address, success, passcode_prefix, created_at)
  SELECT 'net-paused', false, 'n', now() FROM generate_series(1, 30);
  SELECT * INTO v_brake FROM public.passcode_brake_status(v_show, 'net-paused');
  IF NOT v_brake.brake_on OR v_brake.can_open THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: a paused network is not offered an opening, got %', v_brake;
  END IF;
  PERFORM pg_temp.expect('paused network not opened',
    public.open_passcode_connection(v_show, 'net-paused', v_user), 'limit_reached');
  PERFORM pg_temp.expect('opened', public.open_passcode_connection(v_show, 'net-third', v_user),
    'opened');
  IF EXISTS (SELECT 1 FROM public._passcode_show_networks(v_show, NULL) n
              WHERE n = 'net-third') THEN
    RAISE EXCEPTION 'FAIL MYK9-3917: an opening is not a sign-in, so a later lift cannot reach it';
  END IF;
  PERFORM pg_temp.expect('fourth',
    public.open_passcode_connection(v_show, 'net-fourth', v_user), 'limit_reached');
END
$$;

-- Clients cannot call the new functions.
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000391721","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.open_passcode_connection('00000000-0000-0000-0000-000000391731', 'net-x',
      '00000000-0000-0000-0000-000000391721');
    RAISE EXCEPTION 'FAIL MYK9-3917: clients must not call open_passcode_connection';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.passcode_brake_status('00000000-0000-0000-0000-000000391731', 'net-x');
    RAISE EXCEPTION 'FAIL MYK9-3917: clients must not call passcode_brake_status';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;
RESET ROLE;

ROLLBACK;
