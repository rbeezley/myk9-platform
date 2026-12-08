-- MYK9-2884 (merge people, phase 2): the read-only merge preview.
--
-- A fixture pair, Kim Kept (K) and Kim Merged (M), both with a sign-in, plus a site admin (A)
-- and a plain exhibitor (O). Asserts:
--   1. anon cannot call person_merge_preview; a signed-in non-admin is refused (42501).
--   2. For a clean pair the admin sees no blocks, the counts of what moves, the collisions
--      under unique rules (user_roles, club_members, and user_milestones' primary key), every
--      role that changes hands, the blank contact field that is filled, the warnings, and the
--      suggested kept record (the most recently used sign-in).
--   3. Each block appears with its fix: money in flight (also through someone else's cart), a
--      show running today or tomorrow (with a day's slack for time zones),
--      judging her own entry, the admin's own record, a merge chain, the same record, and an
--      unmapped person column.
--   4. A kept grant that is off now and turns back on is reported as turns_on.
--
-- All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002884001', 'MYK9-2884 Club');

INSERT INTO public.people (id, first_name, last_name, email, phone)
VALUES
  ('00000000-0000-0000-0000-000002884010', 'Ada', 'Admin', 'myk9-2884-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000002884011', 'Kim', 'Kept', 'myk9-2884-kept@example.test', NULL),
  ('00000000-0000-0000-0000-000002884012', 'Kim', 'Merged', 'myk9-2884-merged@example.test', '555-0101'),
  ('00000000-0000-0000-0000-000002884013', 'Otto', 'Other', 'myk9-2884-other@example.test', NULL);

-- handle_new_user adopts each person by email.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
VALUES
  ('00000000-0000-0000-0000-000002884100', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'myk9-2884-admin@example.test', '', now(), now(), now(), '{}', '{}',
   false, false, false, now()),
  ('00000000-0000-0000-0000-000002884101', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'myk9-2884-kept@example.test', '', now(), now(), now(), '{}', '{}',
   false, false, false, now() - interval '1 day'),
  ('00000000-0000-0000-0000-000002884102', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'myk9-2884-merged@example.test', '', now(), now(), now(), '{}', '{}',
   false, false, false, now() - interval '30 days'),
  ('00000000-0000-0000-0000-000002884103', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'myk9-2884-other@example.test', '', now(), now(), now(), '{}', '{}',
   false, false, false, now());

DO $$
BEGIN
  IF (SELECT count(*) FROM public.people
      WHERE id::text LIKE '00000000-0000-0000-0000-00000288401%' AND auth_user_id IS NOT NULL) <> 4 THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not adopt the seeded people by email';
  END IF;
END;
$$;

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id, club_id)
SELECT p.id, r.id, true, p.auth_user_id, x.club_id
FROM (VALUES
  ('00000000-0000-0000-0000-000002884010'::uuid, 'site_admin', NULL::uuid),
  ('00000000-0000-0000-0000-000002884011'::uuid, 'exhibitor', NULL::uuid),
  ('00000000-0000-0000-0000-000002884012'::uuid, 'exhibitor', NULL::uuid),
  ('00000000-0000-0000-0000-000002884012'::uuid, 'secretary', '00000000-0000-0000-0000-000002884001'::uuid),
  ('00000000-0000-0000-0000-000002884013'::uuid, 'exhibitor', NULL::uuid)
) AS x(person_id, role_name, club_id)
JOIN public.people p ON p.id = x.person_id
JOIN public.roles r ON r.name = x.role_name
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles u
  WHERE u.user_id = p.id AND u.role_id = r.id AND u.club_id IS NOT DISTINCT FROM x.club_id
);

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES
  ('00000000-0000-0000-0000-000002884001', '00000000-0000-0000-0000-000002884011', 'active'),
  ('00000000-0000-0000-0000-000002884001', '00000000-0000-0000-0000-000002884012', 'active');

INSERT INTO public.user_milestones (user_id, milestone_key, achieved_at, tip_dismissed)
VALUES
  ('00000000-0000-0000-0000-000002884101', 'first_entry', now() - interval '2 days', false),
  ('00000000-0000-0000-0000-000002884102', 'first_entry', now() - interval '40 days', true);

-- A show well in the future: no "show under way" block until section 3b moves it.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000002884002', 'MYK9-2884 Show', 'AKC',
        current_date + 30, current_date + 31, '00000000-0000-0000-0000-000002884001', 'published');
INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000002884003', '00000000-0000-0000-0000-000002884002',
        'MYK9-2884 Trial', current_date + 30);
INSERT INTO public.classes (id, trial_id, name, status)
VALUES
  ('00000000-0000-0000-0000-000002884004', '00000000-0000-0000-0000-000002884003', 'Container Novice', 'upcoming'),
  ('00000000-0000-0000-0000-000002884005', '00000000-0000-0000-0000-000002884003', 'Interior Novice', 'upcoming');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES
  ('00000000-0000-0000-0000-000002884020', 'Rex', 'Rex', 'Beagle', '00000000-0000-0000-0000-000002884011'),
  ('00000000-0000-0000-0000-000002884021', 'rex ', 'Rex', 'Beagle', '00000000-0000-0000-0000-000002884012'),
  ('00000000-0000-0000-0000-000002884022', 'Bolt', 'Bolt', 'Collie', '00000000-0000-0000-0000-000002884012');

GRANT INSERT ON public.entries TO service_role;
SET LOCAL ROLE service_role;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC (American Kennel Club)', 'SR' || upper(substr(md5(d.id::text), 1, 8)), true
FROM public.dogs d
WHERE d.id::text LIKE '00000000-0000-0000-0000-00000288402%';
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband,
  is_in_ring, is_scored, entry_fee, payment_status, payment_method
)
VALUES
  ('00000000-0000-0000-0000-000002884030', '00000000-0000-0000-0000-000002884020',
   '00000000-0000-0000-0000-000002884004', '00000000-0000-0000-0000-000002884002',
   '00000000-0000-0000-0000-000002884003', '00000000-0000-0000-0000-000002884011',
   'confirmed', 101, false, false, 30, 'paid', 'cash'),
  ('00000000-0000-0000-0000-000002884031', '00000000-0000-0000-0000-000002884022',
   '00000000-0000-0000-0000-000002884004', '00000000-0000-0000-0000-000002884002',
   '00000000-0000-0000-0000-000002884003', '00000000-0000-0000-0000-000002884012',
   'confirmed', 102, false, false, 30, 'paid', 'cash');
RESET ROLE;

-- ============================================================================
-- 1. Who may call it.
-- ============================================================================
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.person_merge_preview(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute person_merge_preview';
  END IF;
  RAISE NOTICE 'PASS anon cannot execute person_merge_preview';
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884103', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.person_merge_preview('00000000-0000-0000-0000-000002884011',
                                        '00000000-0000-0000-0000-000002884012');
    RAISE EXCEPTION 'FAIL a non-admin read a merge preview';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS a non-admin is refused';
  END;
END;
$$;
RESET ROLE;

-- ============================================================================
-- 2. A clean pair.
-- ============================================================================
CREATE TEMP TABLE myk9_2884_preview (doc jsonb) ON COMMIT DROP;
GRANT ALL ON myk9_2884_preview TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
INSERT INTO myk9_2884_preview
SELECT public.person_merge_preview('00000000-0000-0000-0000-000002884011',
                                   '00000000-0000-0000-0000-000002884012');
RESET ROLE;

DO $$
DECLARE
  d jsonb := (SELECT doc FROM myk9_2884_preview);
  v_move jsonb;
  v_codes text;
BEGIN
  IF jsonb_array_length(d -> 'blocks') <> 0 THEN
    RAISE EXCEPTION 'FAIL a clean pair has blocks: %', d -> 'blocks';
  END IF;

  IF d ->> 'suggested_kept_id' <> '00000000-0000-0000-0000-000002884011' THEN
    RAISE EXCEPTION 'FAIL suggested kept record should be the most recent sign-in (Kim Kept), got %', d ->> 'suggested_kept_id';
  END IF;
  IF d ->> 'kept_sign_in_email' <> 'myk9-2884-kept@example.test'
     OR d ->> 'other_sign_in_email' <> 'myk9-2884-merged@example.test' THEN
    RAISE EXCEPTION 'FAIL sign-ins: kept %, other %', d ->> 'kept_sign_in_email', d ->> 'other_sign_in_email';
  END IF;

  -- rows / collisions per mapped column
  FOR v_move IN SELECT * FROM jsonb_array_elements(jsonb_build_array(
      jsonb_build_object('t', 'dogs', 'c', 'owner_id', 'rows', 2, 'col', 0),
      jsonb_build_object('t', 'entries', 'c', 'handler_id', 'rows', 1, 'col', 0),
      jsonb_build_object('t', 'user_roles', 'c', 'user_id', 'rows', 2, 'col', 1),
      jsonb_build_object('t', 'club_members', 'c', 'person_id', 'rows', 1, 'col', 1),
      jsonb_build_object('t', 'user_milestones', 'c', 'user_id', 'rows', 1, 'col', 1)))
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(d -> 'moves') m
      WHERE m ->> 'table' = v_move ->> 't' AND m ->> 'column' = v_move ->> 'c'
        AND (m ->> 'rows')::int = (v_move ->> 'rows')::int
        AND (m ->> 'collisions')::int = (v_move ->> 'col')::int
    ) THEN
      RAISE EXCEPTION 'FAIL move %.%: want rows % collisions %, preview has %', v_move ->> 't', v_move ->> 'c',
        v_move ->> 'rows', v_move ->> 'col',
        (SELECT m FROM jsonb_array_elements(d -> 'moves') m
         WHERE m ->> 'table' = v_move ->> 't' AND m ->> 'column' = v_move ->> 'c');
    END IF;
  END LOOP;

  -- History columns are never listed.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'moves') m WHERE m ->> 'rule' NOT IN ('moves', 'dedupes')) THEN
    RAISE EXCEPTION 'FAIL the preview lists a column that stays';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'roles') r
                 WHERE r ->> 'role' = 'secretary' AND r ->> 'club' = 'MYK9-2884 Club'
                   AND (r ->> 'kept_already_has')::boolean = false)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'roles') r
                    WHERE r ->> 'role' = 'exhibitor' AND (r ->> 'kept_already_has')::boolean) THEN
    RAISE EXCEPTION 'FAIL roles changing hands: %', d -> 'roles';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'fills') f
                 WHERE f ->> 'field' = 'phone' AND f ->> 'value' = '555-0101') THEN
    RAISE EXCEPTION 'FAIL the blank phone is not filled: %', d -> 'fills';
  END IF;

  SELECT string_agg(w ->> 'code', ',' ORDER BY w ->> 'code') INTO v_codes
  FROM jsonb_array_elements(d -> 'warnings') w;
  IF v_codes IS DISTINCT FROM 'maybe_same_dog,two_dogs_same_class,two_sign_ins' THEN
    RAISE EXCEPTION 'FAIL warnings: want maybe_same_dog,two_dogs_same_class,two_sign_ins, got %', v_codes;
  END IF;

  RAISE NOTICE 'PASS a clean pair: no blocks, counts, collisions, roles, fills, warnings, suggestion';
END;
$$;

-- ============================================================================
-- 3. Blocks. Each change is made as the table owner and rolled back to a savepoint.
-- ============================================================================
CREATE FUNCTION pg_temp.myk9_2884_block_codes(p_kept uuid, p_merged uuid)
RETURNS text
LANGUAGE sql
AS $$
  SELECT coalesce(string_agg(b ->> 'code', ',' ORDER BY b ->> 'code'), '')
  FROM jsonb_array_elements(public.person_merge_preview(p_kept, p_merged) -> 'blocks') b
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2884_block_codes(uuid, uuid) TO authenticated;

CREATE FUNCTION pg_temp.myk9_2884_expect(p_kept uuid, p_merged uuid, p_want text, p_label text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_got text;
BEGIN
  v_got := pg_temp.myk9_2884_block_codes(p_kept, p_merged);
  IF v_got IS DISTINCT FROM p_want THEN
    RAISE EXCEPTION 'FAIL %: want blocks [%], got [%]', p_label, p_want, v_got;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2884_expect(uuid, uuid, text, text) TO authenticated;

-- 3a. Money in flight: an entry waiting for payment.
SAVEPOINT money;
UPDATE public.entries SET payment_status = 'pending', payment_method = NULL
WHERE id = '00000000-0000-0000-0000-000002884031';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'money_in_flight', 'an entry waiting for payment blocks the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT money;

-- 3b. A show running today or tomorrow.
SAVEPOINT running;
-- Show dates are derived from its trials (derive_show_dates_*), so move the trial.
UPDATE public.trials SET date = current_date
WHERE id = '00000000-0000-0000-0000-000002884003';
-- Moving the date queues a "show changed" email for each record; two unsent ones are their own
-- block (shared_show_lifecycle_email_jobs, MYK9-2885), so clear them to test the date alone.
DELETE FROM public.show_lifecycle_email_jobs WHERE show_id = '00000000-0000-0000-0000-000002884002';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.shows WHERE id = '00000000-0000-0000-0000-000002884002'
                 AND start_date < now() + interval '1 day') THEN
    RAISE EXCEPTION 'FIXTURE the show did not move to today: %',
      (SELECT start_date FROM public.shows WHERE id = '00000000-0000-0000-0000-000002884002');
  END IF;
END;
$$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'show_under_way', 'a show running today blocks the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT running;

-- 3a2. Money in flight: Otto's open cart names Kim Merged as a handler.
SAVEPOINT third_party_cart;
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT p.id, p.auth_user_id FROM public.people p
WHERE p.id = '00000000-0000-0000-0000-000002884013'
  AND NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.person_id = p.id);
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT '00000000-0000-0000-0000-000002884040', ep.id, '00000000-0000-0000-0000-000002884002', 'active'
FROM public.exhibitor_profiles ep WHERE ep.person_id = '00000000-0000-0000-0000-000002884013';
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents, handler_id)
VALUES ('00000000-0000-0000-0000-000002884040', '00000000-0000-0000-0000-000002884020',
        '00000000-0000-0000-0000-000002884005', 3000, '00000000-0000-0000-0000-000002884012');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'money_in_flight', 'someone else''s open cart handled by either record blocks the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT third_party_cart;

-- 3b2. A show that ended yesterday (UTC) can still be running in a western time zone.
SAVEPOINT ended_yesterday;
UPDATE public.trials SET date = current_date - 1
WHERE id = '00000000-0000-0000-0000-000002884003';
-- Moving the date queues a "show changed" email for each record; two unsent ones are their own
-- block (shared_show_lifecycle_email_jobs, MYK9-2885), so clear them to test the date alone.
DELETE FROM public.show_lifecycle_email_jobs WHERE show_id = '00000000-0000-0000-0000-000002884002';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'show_under_way', 'a show on yesterday''s date still blocks the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT ended_yesterday;

-- 3b3. A show three days gone no longer blocks.
SAVEPOINT long_over;
UPDATE public.trials SET date = current_date - 3
WHERE id = '00000000-0000-0000-0000-000002884003';
-- Moving the date queues a "show changed" email for each record; two unsent ones are their own
-- block (shared_show_lifecycle_email_jobs, MYK9-2885), so clear them to test the date alone.
DELETE FROM public.show_lifecycle_email_jobs WHERE show_id = '00000000-0000-0000-0000-000002884002';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                '', 'a show three days over does not block the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT long_over;

-- 3c. Judging her own entry: Kim Kept judges the class Kim Merged's dog is entered in.
SAVEPOINT judging;
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status)
VALUES ('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884002',
        '00000000-0000-0000-0000-000002884003', '00000000-0000-0000-0000-000002884004', 'confirmed');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'judging_own_entry', 'judging her own entry blocks the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT judging;

-- 3d. The admin's own record, and the same record twice.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884010', '00000000-0000-0000-0000-000002884013',
                                'own_record', 'the admin''s own record blocks the merge');
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884011',
                                'same_record', 'the same record twice is refused');
RESET ROLE;

-- 3e. A merge chain: Kim Merged was already merged into Otto.
SAVEPOINT chain;
UPDATE public.people SET merged_into_id = '00000000-0000-0000-0000-000002884013'
WHERE id = '00000000-0000-0000-0000-000002884012';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'merge_chain', 'an already merged record blocks the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT chain;

-- 3f. A person column with no merge rule stops every merge.
SAVEPOINT unmapped;
CREATE TABLE public.myk9_2884_probe (id uuid PRIMARY KEY, person_id uuid REFERENCES public.people (id));
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
SELECT pg_temp.myk9_2884_expect('00000000-0000-0000-0000-000002884011', '00000000-0000-0000-0000-000002884012',
                                'unmapped_columns', 'an unmapped person column blocks every merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT unmapped;


-- ============================================================================
-- 4. A kept grant that is off now turns back on: the preview says so.
-- ============================================================================
SAVEPOINT reactivate;
INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id, club_id)
SELECT p.id, r.id, false, p.auth_user_id, '00000000-0000-0000-0000-000002884001'
FROM public.people p, public.roles r
WHERE p.id = '00000000-0000-0000-0000-000002884011' AND r.name = 'secretary';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002884100', true);
DO $$
DECLARE
  d jsonb := public.person_merge_preview('00000000-0000-0000-0000-000002884011',
                                         '00000000-0000-0000-0000-000002884012');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'roles') r
                 WHERE r ->> 'role' = 'secretary'
                   AND (r ->> 'turns_on')::boolean
                   AND NOT (r ->> 'kept_already_has')::boolean) THEN
    RAISE EXCEPTION 'FAIL a switched-off kept grant that turns on: %', d -> 'roles';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'roles') r
             WHERE r ->> 'role' = 'exhibitor' AND (r ->> 'turns_on')::boolean) THEN
    RAISE EXCEPTION 'FAIL an active kept grant is reported as turning on: %', d -> 'roles';
  END IF;
  RAISE NOTICE 'PASS a switched-off kept grant is reported as turning back on';
END;
$$;
RESET ROLE;
ROLLBACK TO SAVEPOINT reactivate;

ROLLBACK;
