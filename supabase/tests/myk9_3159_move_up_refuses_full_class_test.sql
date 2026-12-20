-- MYK9-3159: move_up_entry refuses a full destination class when the move arrives.
--
-- Executes the INSTALLED function as the secretary. Every fixture rolls back.
--   1. A class at its max_entries refuses the move (22023, HINT class_full): the source stays
--      as it was, no destination row exists, and no wait-list row is written.
--   2. A class with a free seat takes the move.
--   3. A replay of a move that already committed succeeds even though the class is now full.
--   4. A judge whose day is at capacity refuses a move into another judge's class...
--   5. ...but accepts a move between two classes of the SAME judge that day (the dog leaves one
--      seat as it takes the other).
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database.

BEGIN;

CREATE FUNCTION pg_temp.expect(label text, got text, want text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL %: expected %, got %', label, want, got;
  END IF;
  RAISE NOTICE 'PASS %', label;
END;
$$;

INSERT INTO public.roles (id, name, description, is_system)
VALUES ('00000000-0000-0000-0000-000003159801', 'secretary', 'MYK9-3159 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000003159001', 'MYK9-3159 Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          accept_check_payments, accept_cash_payments, mail_in_strategy)
VALUES ('00000000-0000-0000-0000-000003159011', 'MYK9-3159 Show', 'AKC',
        current_date + 10, current_date + 11, '00000000-0000-0000-0000-000003159001',
        'published', true, true, 'none');

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type)
VALUES ('00000000-0000-0000-0000-000003159021', '00000000-0000-0000-0000-000003159011',
        'MYK9-3159 Trial', current_date + 10, 'AKC', 'Scent Work');

-- 031 = Source class, 032 = limit 1 (full), 033 = limit 2 (one free seat), 034 / 035 = judge classes.
INSERT INTO public.classes (id, trial_id, name, element, level, max_entries, allow_waitlist)
VALUES
  ('00000000-0000-0000-0000-000003159031', '00000000-0000-0000-0000-000003159021', 'Source', 'Container', 'Novice', NULL, true),
  ('00000000-0000-0000-0000-000003159032', '00000000-0000-0000-0000-000003159021', 'Full', 'Container', 'Advanced', 1, true),
  ('00000000-0000-0000-0000-000003159033', '00000000-0000-0000-0000-000003159021', 'Free', 'Container', 'Excellent', 2, false),
  ('00000000-0000-0000-0000-000003159034', '00000000-0000-0000-0000-000003159021', 'Judge A one', 'Interior', 'Novice', NULL, false),
  ('00000000-0000-0000-0000-000003159035', '00000000-0000-0000-0000-000003159021', 'Judge A two', 'Interior', 'Advanced', NULL, false),
  ('00000000-0000-0000-0000-000003159036', '00000000-0000-0000-0000-000003159021', 'Judge B', 'Interior', 'Excellent', NULL, false);

INSERT INTO public.dogs (id, name, call_name, breed, status)
SELECT ('00000000-0000-0000-0000-0000031590' || n)::uuid, 'MYK9-3159 Dog ' || n, 'D' || n, 'Beagle', 'active'
FROM (VALUES ('41'),('42'),('43'),('44'),('45'),('46'),('47'),('48')) v(n);

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT ('00000000-0000-0000-0000-0000031590' || n)::uuid, 'AKC', 'SR31590' || n, true
FROM (VALUES ('41'),('42'),('43'),('44'),('45'),('46'),('47'),('48')) v(n);

INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES ('00000000-0000-0000-0000-000003159051', 'Club', 'Secretary', '00000000-0000-0000-0000-000003159151'),
       ('00000000-0000-0000-0000-000003159052', 'Judge', 'A', NULL),
       ('00000000-0000-0000-0000-000003159053', 'Judge', 'B', NULL);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003159051', id, '00000000-0000-0000-0000-000003159001',
       true, '00000000-0000-0000-0000-000003159151'
FROM public.roles WHERE name = 'secretary';

-- Judge A's day holds 2 dogs, Judge B's day holds 1.
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status, day_capacity_override)
VALUES
  ('00000000-0000-0000-0000-000003159052', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', '00000000-0000-0000-0000-000003159034', 'confirmed', 2),
  ('00000000-0000-0000-0000-000003159052', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', '00000000-0000-0000-0000-000003159035', 'confirmed', 2),
  ('00000000-0000-0000-0000-000003159053', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', '00000000-0000-0000-0000-000003159036', 'confirmed', 1);

SET LOCAL ROLE service_role;
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, check_in_status,
                            payment_status, payment_method, entry_fee, armband, entry_source)
VALUES
  -- Dogs to move out of "Source".
  ('00000000-0000-0000-0000-000003159061', '00000000-0000-0000-0000-000003159041', '00000000-0000-0000-0000-000003159031', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '201', 'myk9'),
  ('00000000-0000-0000-0000-000003159062', '00000000-0000-0000-0000-000003159042', '00000000-0000-0000-0000-000003159031', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '202', 'myk9'),
  ('00000000-0000-0000-0000-000003159063', '00000000-0000-0000-0000-000003159043', '00000000-0000-0000-0000-000003159031', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '203', 'myk9'),
  -- The seat holders: "Full" holds 1 of 1, "Free" holds 1 of 2.
  ('00000000-0000-0000-0000-000003159064', '00000000-0000-0000-0000-000003159044', '00000000-0000-0000-0000-000003159032', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '204', 'myk9'),
  ('00000000-0000-0000-0000-000003159065', '00000000-0000-0000-0000-000003159045', '00000000-0000-0000-0000-000003159033', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '205', 'myk9'),
  -- Judge A's day: two dogs (at capacity 2); Judge B's day: one dog (at capacity 1).
  ('00000000-0000-0000-0000-000003159066', '00000000-0000-0000-0000-000003159046', '00000000-0000-0000-0000-000003159034', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '206', 'myk9'),
  ('00000000-0000-0000-0000-000003159067', '00000000-0000-0000-0000-000003159047', '00000000-0000-0000-0000-000003159035', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '207', 'myk9'),
  ('00000000-0000-0000-0000-000003159068', '00000000-0000-0000-0000-000003159048', '00000000-0000-0000-0000-000003159036', '00000000-0000-0000-0000-000003159011', '00000000-0000-0000-0000-000003159021', 'confirmed', 'no-status', 'paid', 'check', 30, '208', 'myk9');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003159151', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000003159151","role":"authenticated","app_metadata":{}}', true);

-- 1. A full class refuses; nothing is written.
DO $$
DECLARE
  v_state text;
  v_hint text;
BEGIN
  BEGIN
    PERFORM public.move_up_entry('00000000-0000-0000-0000-000003159061',
      '00000000-0000-0000-0000-000003159032', '00000000-0000-0000-0000-000003159071');
    RAISE EXCEPTION 'FAIL move_up_entry moved a dog into a full class';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF v_hint IS DISTINCT FROM 'class_full' THEN
      RAISE EXCEPTION 'FAIL refusal hint was %', v_hint;
    END IF;
  END;
  PERFORM pg_temp.expect('1a full class refused with class_full', 'ok', 'ok');
  SELECT entry_status INTO v_state FROM public.entries WHERE id = '00000000-0000-0000-0000-000003159061';
  PERFORM pg_temp.expect('1b source untouched', v_state, 'confirmed');
  PERFORM pg_temp.expect('1c no destination row',
    (SELECT count(*)::text FROM public.entries WHERE id = '00000000-0000-0000-0000-000003159071'), '0');
  PERFORM pg_temp.expect('1d no wait-list row',
    (SELECT count(*)::text FROM public.waitlist_entries WHERE class_id = '00000000-0000-0000-0000-000003159032'), '0');
END;
$$;

-- 2 and 3. A free seat takes the move; the replay still succeeds once the class is full.
DO $$
DECLARE
  v_id uuid;
BEGIN
  v_id := public.move_up_entry('00000000-0000-0000-0000-000003159062',
    '00000000-0000-0000-0000-000003159033', '00000000-0000-0000-0000-000003159072');
  PERFORM pg_temp.expect('2a destination created', v_id::text, '00000000-0000-0000-0000-000003159072');
  PERFORM pg_temp.expect('2b source moved',
    (SELECT entry_status FROM public.entries WHERE id = '00000000-0000-0000-0000-000003159062'), 'moved');
  -- "Free" now holds 2 of 2: a second dog is refused, the first dog's replay is not.
  BEGIN
    PERFORM public.move_up_entry('00000000-0000-0000-0000-000003159063',
      '00000000-0000-0000-0000-000003159033', '00000000-0000-0000-0000-000003159073');
    RAISE EXCEPTION 'FAIL move_up_entry overbooked the class by one';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    PERFORM pg_temp.expect('2c the class filled by the first move refuses the next', 'ok', 'ok');
  END;
  v_id := public.move_up_entry('00000000-0000-0000-0000-000003159062',
    '00000000-0000-0000-0000-000003159033', '00000000-0000-0000-0000-000003159072');
  PERFORM pg_temp.expect('3 a replay into the now-full class still succeeds', v_id::text,
    '00000000-0000-0000-0000-000003159072');
END;
$$;

-- 4. Judge B's day is full (1 of 1): a move into Judge B's class is refused.
DO $$
BEGIN
  BEGIN
    PERFORM public.move_up_entry('00000000-0000-0000-0000-000003159063',
      '00000000-0000-0000-0000-000003159036', '00000000-0000-0000-0000-000003159074');
    RAISE EXCEPTION 'FAIL move_up_entry ignored a full judge day';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    PERFORM pg_temp.expect('4 a full judge day refuses', 'ok', 'ok');
  END;
END;
$$;

-- 5. Judge A's day is full (2 of 2), but a move between Judge A's own classes keeps the count.
DO $$
DECLARE
  v_id uuid;
BEGIN
  v_id := public.move_up_entry('00000000-0000-0000-0000-000003159066',
    '00000000-0000-0000-0000-000003159035', '00000000-0000-0000-0000-000003159075');
  PERFORM pg_temp.expect('5 a same-judge move at a full judge day succeeds', v_id::text,
    '00000000-0000-0000-0000-000003159075');
END;
$$;

ROLLBACK;
