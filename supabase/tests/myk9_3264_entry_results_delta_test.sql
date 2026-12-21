-- MYK9-3264 (migration 20261220071300): public.entry_results_delta.
--
-- The function returns the replication view's incremental page (updated_at > p_since, keyset
-- (updated_at, id)) as a json array, building the view only for entries a cheap id set says
-- moved. The contract is EXACT PARITY with the view, per caller:
--   1. anon (and PUBLIC) cannot EXECUTE it; authenticated can;
--   2. for every caller and after touching EACH input of the view's updated_at GREATEST (and a
--      few that must not move anything), the rows the function returns equal the rows the view
--      returns for `show_id = S AND updated_at > T`, row for row (to_jsonb equality), in
--      (updated_at, id) order: no false negative, no extra row, no row the caller could not read;
--   3. a caller the view admits nothing to (an outsider, another club's secretary, a ringside
--      claim for another show) gets [] before and after every change;
--   4. keyset paging with a 1-row limit walks exactly the same rows as one big page;
--   5. a NULL show returns []; the limit is clamped to 1..1000;
--   6. the narrowing is real: a one-entry change yields one row for the secretary, not the show.
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations. The fixture and
-- callers are those of myk9_1369_entry_results_changed_since_test.sql (ids 1369xx, deliberately
-- reused: every test rolls back).

BEGIN;

INSERT INTO public.roles (id, name, description, is_system)
VALUES
  ('00000000-0000-0000-0000-000000136801', 'site_admin', 'MYK9-1369 fixture', true),
  ('00000000-0000-0000-0000-000000136802', 'secretary', 'MYK9-1369 fixture', true),
  ('00000000-0000-0000-0000-000000136805', 'steward', 'MYK9-1369 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000136001', 'MYK9-1369 Club'),
       ('00000000-0000-0000-0000-000000136002', 'MYK9-1369 Other Club');

INSERT INTO public.people (id, auth_user_id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000000136011', NULL, 'Owner', 'E1', 'myk91369-e1@example.test'),
  ('00000000-0000-0000-0000-000000136012', NULL, 'Other', 'E2', 'myk91369-e2@example.test'),
  ('00000000-0000-0000-0000-000000136013', NULL, 'Handler', 'H', 'myk91369-h@example.test'),
  ('00000000-0000-0000-0000-000000136014', NULL, 'Secretary', 'S', 'myk91369-s@example.test'),
  ('00000000-0000-0000-0000-000000136015', NULL, 'Judge', 'J', 'myk91369-j@example.test'),
  ('00000000-0000-0000-0000-000000136016', NULL, 'Steward', 'ST', 'myk91369-st@example.test'),
  ('00000000-0000-0000-0000-000000136017', NULL, 'Outsider', 'OUT', 'myk91369-out@example.test'),
  ('00000000-0000-0000-0000-000000136018', NULL, 'OtherSec', 'OS', 'myk91369-os@example.test'),
  ('00000000-0000-0000-0000-000000136019', NULL, 'CoOwner', 'CO', 'myk91369-co@example.test'),
  ('00000000-0000-0000-0000-000000136022', NULL, 'CoWithdrawn', 'CW', 'myk91369-cw@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT u.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000000136111', 'myk91369-e1@example.test'),
  ('00000000-0000-0000-0000-000000136112', 'myk91369-e2@example.test'),
  ('00000000-0000-0000-0000-000000136113', 'myk91369-h@example.test'),
  ('00000000-0000-0000-0000-000000136114', 'myk91369-s@example.test'),
  ('00000000-0000-0000-0000-000000136115', 'myk91369-j@example.test'),
  ('00000000-0000-0000-0000-000000136116', 'myk91369-st@example.test'),
  ('00000000-0000-0000-0000-000000136117', 'myk91369-out@example.test'),
  ('00000000-0000-0000-0000-000000136118', 'myk91369-os@example.test'),
  ('00000000-0000-0000-0000-000000136119', 'myk91369-co@example.test'),
  ('00000000-0000-0000-0000-000000136122', 'myk91369-cw@example.test')
) AS u(id, email);

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000136020', 'MYK9-1369 Show', 'AKC',
        current_date, current_date + 1, '00000000-0000-0000-0000-000000136001', 'published');

INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000000136030', '00000000-0000-0000-0000-000000136020',
        'MYK9-1369 Trial', current_date);

-- Manual release everywhere: results are hidden from non-staff until released.
INSERT INTO public.show_visibility_settings (
  show_id, preset, placement_timing, qualification_timing, time_timing, faults_timing
) VALUES ('00000000-0000-0000-0000-000000136020', 'review',
          'manual_release', 'manual_release', 'manual_release', 'manual_release');

INSERT INTO public.classes (id, trial_id, name, status)
VALUES ('00000000-0000-0000-0000-000000136040', '00000000-0000-0000-0000-000000136030',
        'Container Novice', 'upcoming');

INSERT INTO public.trial_visibility_overrides (trial_id, preset)
VALUES ('00000000-0000-0000-0000-000000136030', 'review');
INSERT INTO public.class_visibility_overrides (class_id, preset)
VALUES ('00000000-0000-0000-0000-000000136040', 'review');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id, co_owner_id)
VALUES
  ('00000000-0000-0000-0000-000000136051', 'Alpha Registered', 'Alpha', 'Beagle',
   '00000000-0000-0000-0000-000000136011', '00000000-0000-0000-0000-000000136019'),
  ('00000000-0000-0000-0000-000000136052', 'Bravo Registered', 'Bravo', 'Beagle',
   '00000000-0000-0000-0000-000000136012', NULL),
  ('00000000-0000-0000-0000-000000136053', 'Charlie Registered', 'Charlie', 'Beagle',
   '00000000-0000-0000-0000-000000136012', '00000000-0000-0000-0000-000000136022');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC (American Kennel Club)', 'SR1369' || right(d.id::text, 3), true
FROM public.dogs d
WHERE d.id::text LIKE '00000000-0000-0000-0000-00000013605_';

-- A: owner E1, co-owner CO, handled by H.  B: E2's dog.
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, payment_status,
  entry_fee, armband, run_order, is_scored, result_status, search_time_seconds,
  total_faults, total_score, final_placement
) VALUES
  ('00000000-0000-0000-0000-000000136061', '00000000-0000-0000-0000-000000136051',
   '00000000-0000-0000-0000-000000136040', '00000000-0000-0000-0000-000000136020',
   '00000000-0000-0000-0000-000000136030', '00000000-0000-0000-0000-000000136013',
   'confirmed', 'paid', 25, '101', 1, true, 'qualified', 30.5, 0, 100, 1),
  ('00000000-0000-0000-0000-000000136062', '00000000-0000-0000-0000-000000136052',
   '00000000-0000-0000-0000-000000136040', '00000000-0000-0000-0000-000000136020',
   '00000000-0000-0000-0000-000000136030', '00000000-0000-0000-0000-000000136012',
   'confirmed', 'paid', 25, '102', 2, true, 'qualified', 41.25, 0, 100, 2),
  -- C: withdrawn, so its co-owner CW is no show exhibitor (is_show_exhibitor
  -- needs a live, non-withdrawn entry) and the view admits CW to nothing.
  ('00000000-0000-0000-0000-000000136063', '00000000-0000-0000-0000-000000136053',
   '00000000-0000-0000-0000-000000136040', '00000000-0000-0000-0000-000000136020',
   '00000000-0000-0000-0000-000000136030', '00000000-0000-0000-0000-000000136012',
   'withdrawn', 'paid', 25, '103', 3, false, NULL, NULL, NULL, NULL, NULL);

INSERT INTO public.judge_assignments (id, person_id, show_id, trial_id, class_id, status)
VALUES ('00000000-0000-0000-0000-000000136071', '00000000-0000-0000-0000-000000136015',
        '00000000-0000-0000-0000-000000136020', '00000000-0000-0000-0000-000000136030',
        '00000000-0000-0000-0000-000000136040', 'confirmed');

-- MYK9-1950: a judge code belongs to a judge; the assignment trigger may already have minted it.
INSERT INTO public.show_passcodes (id, show_id, role, passcode_hash, passcode_ciphertext, created_at, person_id)
VALUES ('00000000-0000-0000-0000-000000136081', '00000000-0000-0000-0000-000000136020',
        'judge', 'myk9-1369-fixture-hash', NULL, '2026-10-04 15:00:00+00'::timestamptz,
        '00000000-0000-0000-0000-000000136011')
ON CONFLICT (show_id, person_id) WHERE person_id IS NOT NULL
DO UPDATE SET passcode_hash = excluded.passcode_hash, created_at = excluded.created_at;

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT g.person_id::uuid, r.id, g.club_id::uuid, g.show_id::uuid, true, g.auth_id::uuid
FROM (VALUES
  ('00000000-0000-0000-0000-000000136014', '00000000-0000-0000-0000-000000136114', 'secretary',
   '00000000-0000-0000-0000-000000136001', NULL),
  ('00000000-0000-0000-0000-000000136018', '00000000-0000-0000-0000-000000136118', 'secretary',
   '00000000-0000-0000-0000-000000136002', NULL),
  ('00000000-0000-0000-0000-000000136016', '00000000-0000-0000-0000-000000136116', 'steward',
   NULL, '00000000-0000-0000-0000-000000136020')
) AS g(person_id, auth_id, role_name, club_id, show_id)
JOIN public.roles r ON r.name = g.role_name;

-- Act as an account (NULL = anon). Claims are transaction-local.
CREATE FUNCTION pg_temp.act_as(p_auth uuid, p_app_metadata jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_auth IS NULL THEN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  ELSE
    PERFORM set_config('request.jwt.claim.sub', p_auth::text, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', p_auth, 'role', 'authenticated',
                         'app_metadata', p_app_metadata)::text, true);
  END IF;
END;
$$;

-- The callers the view admits rows to, then the ones it admits nothing to.
CREATE TEMP TABLE callers (label text PRIMARY KEY, auth_id uuid, app_metadata jsonb, authorized boolean)
ON COMMIT DROP;
INSERT INTO callers VALUES
  ('secretary',            '00000000-0000-0000-0000-000000136114', '{}', true),
  ('assigned judge',       '00000000-0000-0000-0000-000000136115', '{}', true),
  ('steward',              '00000000-0000-0000-0000-000000136116', '{}', true),
  ('exhibitor (tied)',     '00000000-0000-0000-0000-000000136111', '{}', true),
  ('co-owner (tied)',      '00000000-0000-0000-0000-000000136119', '{}', true),
  ('handler (tied)',       '00000000-0000-0000-0000-000000136113', '{}', true),
  ('show exhibitor (not tied to A)', '00000000-0000-0000-0000-000000136112', '{}', true),
  ('ringside judge passcode', '00000000-0000-0000-0000-000000136199',
   '{"kind":"ringside_passcode","show_id":"00000000-0000-0000-0000-000000136020","ringside_role":"judge","ringside_person_id":"00000000-0000-0000-0000-000000136011","passcode_generation":"2026-10-04T15:00:00+00:00"}', true),
  ('outsider',             '00000000-0000-0000-0000-000000136117', '{}', false),
  ('co-owner of a withdrawn entry only', '00000000-0000-0000-0000-000000136122', '{}', false),
  ('other club secretary', '00000000-0000-0000-0000-000000136118', '{}', false),
  ('ringside claim, other show', '00000000-0000-0000-0000-000000136198',
   '{"kind":"ringside_passcode","show_id":"00000000-0000-0000-0000-000000136999","ringside_role":"judge","passcode_generation":"2026-10-04T15:00:00+00:00"}', false);

-- Backdate every timestamp the view's updated_at reads, triggers bypassed.
CREATE FUNCTION pg_temp.backdate() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.entries SET updated_at = '2000-01-01'
  WHERE show_id = '00000000-0000-0000-0000-000000136020';
  UPDATE public.classes SET updated_at = '2000-01-01', results_inputs_updated_at = '2000-01-01'
  WHERE id = '00000000-0000-0000-0000-000000136040';
  UPDATE public.trials SET updated_at = '2000-01-01'
  WHERE id = '00000000-0000-0000-0000-000000136030';
  UPDATE public.shows SET updated_at = '2000-01-01'
  WHERE id = '00000000-0000-0000-0000-000000136020';
  UPDATE public.show_visibility_settings SET updated_at = '2000-01-01'
  WHERE show_id = '00000000-0000-0000-0000-000000136020';
  UPDATE public.trial_visibility_overrides SET updated_at = '2000-01-01'
  WHERE trial_id = '00000000-0000-0000-0000-000000136030';
  UPDATE public.class_visibility_overrides SET updated_at = '2000-01-01'
  WHERE class_id = '00000000-0000-0000-0000-000000136040';
  UPDATE public.dogs SET updated_at = '2000-01-01'
  WHERE id::text LIKE '00000000-0000-0000-0000-00000013605_';
  UPDATE public.people SET updated_at = '2000-01-01'
  WHERE id::text LIKE '00000000-0000-0000-0000-0000001360__';
  UPDATE public.exhibitor_profiles SET updated_at = '2000-01-01'
  WHERE auth_user_id::text LIKE '00000000-0000-0000-0000-0000001361__';
  EXECUTE 'UPDATE private.results_privacy_epoch SET updated_at = ''2000-01-01''';
  -- MYK9-1476: the fixture's user_roles inserts stamped the callers' access epochs.
  EXECUTE 'UPDATE private.user_access_epoch SET changed_at = ''2000-01-01''';
  SET LOCAL session_replication_role = origin;
END;
$$;


-- All pages of the function for this caller and watermark, walking the keyset p_limit rows at a
-- time, as one jsonb array.
CREATE FUNCTION pg_temp.fn_rows(p_label text, p_since timestamptz, p_limit integer DEFAULT 1000)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  c record;
  page jsonb;
  acc jsonb := '[]'::jsonb;
  last_row jsonb;
  guard integer := 0;
BEGIN
  SELECT * INTO c FROM callers WHERE label = p_label;
  PERFORM pg_temp.act_as(c.auth_id, c.app_metadata);
  EXECUTE 'SET LOCAL ROLE authenticated';
  LOOP
    guard := guard + 1;
    IF guard > 50 THEN RAISE EXCEPTION 'FAIL 4 paging did not terminate'; END IF;
    IF last_row IS NULL THEN
      page := public.entry_results_delta('00000000-0000-0000-0000-000000136020', p_since,
                                         NULL, NULL, p_limit)::jsonb;
    ELSE
      page := public.entry_results_delta('00000000-0000-0000-0000-000000136020', p_since,
                                         (last_row ->> 'updated_at')::timestamptz,
                                         (last_row ->> 'id')::uuid, p_limit)::jsonb;
    END IF;
    EXIT WHEN jsonb_array_length(page) = 0;
    acc := acc || page;
    last_row := page -> (jsonb_array_length(page) - 1);
  END LOOP;
  EXECUTE 'RESET ROLE';
  RETURN acc;
END;
$$;

CREATE FUNCTION pg_temp.view_rows(p_label text, p_since timestamptz)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  c record;
  r jsonb;
BEGIN
  SELECT * INTO c FROM callers WHERE label = p_label;
  PERFORM pg_temp.act_as(c.auth_id, c.app_metadata);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT COALESCE(jsonb_agg(to_jsonb(z) ORDER BY z.updated_at, z.id), '[]'::jsonb) INTO r
  FROM (
    SELECT v.* FROM public.view_authenticated_entry_results_replication v
    WHERE v.show_id = '00000000-0000-0000-0000-000000136020' AND v.updated_at > p_since
  ) z;
  EXECUTE 'RESET ROLE';
  RETURN r;
END;
$$;

-- Parity for every caller; the secretary's row count must not exceed p_secretary_rows (the
-- narrowing check: parity alone would also pass if every change read the whole show).
CREATE FUNCTION pg_temp.assert_parity(p_input text, p_secretary_rows integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  c record;
  t constant timestamptz := '2001-01-01';
  want jsonb;
  got jsonb;
  got_paged jsonb;
BEGIN
  FOR c IN SELECT * FROM callers ORDER BY label LOOP
    want := pg_temp.view_rows(c.label, t);
    got := pg_temp.fn_rows(c.label, t);
    got_paged := pg_temp.fn_rows(c.label, t, 1);
    IF got IS DISTINCT FROM want THEN
      RAISE EXCEPTION 'FAIL 2 [%] % function rows differ from the view: want % got %',
        p_input, c.label, want, got;
    END IF;
    IF got_paged IS DISTINCT FROM want THEN
      RAISE EXCEPTION 'FAIL 4 [%] % one-row paging differs from the view: want % got %',
        p_input, c.label, want, got_paged;
    END IF;
    IF NOT c.authorized AND jsonb_array_length(got) <> 0 THEN
      RAISE EXCEPTION 'FAIL 3 [%] % reads rows it should not: %', p_input, c.label, got;
    END IF;
  END LOOP;
  IF p_secretary_rows IS NOT NULL
     AND jsonb_array_length(pg_temp.fn_rows('secretary', t)) > p_secretary_rows THEN
    RAISE EXCEPTION 'FAIL 6 [%] secretary expected at most % rows, got %', p_input, p_secretary_rows,
      jsonb_array_length(pg_temp.fn_rows('secretary', t));
  END IF;
  RAISE NOTICE 'PASS [%] secretary rows=%', p_input,
    jsonb_array_length(pg_temp.fn_rows('secretary', t));
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. Grants.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 1 anon can EXECUTE entry_results_delta';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 1 authenticated cannot EXECUTE entry_results_delta';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
    WHERE p.oid = 'public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer)'::regprocedure
      AND a.grantee = 0
  ) THEN
    RAISE EXCEPTION 'FAIL 1 PUBLIC holds EXECUTE on entry_results_delta';
  END IF;
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM public.entry_results_delta('00000000-0000-0000-0000-000000136020', now());
    RAISE EXCEPTION 'FAIL 1 anon call succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = 'public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer)'::regprocedure
      AND p.prosecdef AND p.provolatile = 's'
      AND p.proconfig @> ARRAY['search_path=""']
  ) THEN
    RAISE EXCEPTION 'FAIL 1 entry_results_delta must be STABLE SECURITY DEFINER with an empty search_path';
  END IF;
  RAISE NOTICE 'PASS 1 anon and PUBLIC cannot execute; authenticated can';
END;
$$;

-- ---------------------------------------------------------------------------
-- 2/3/4/6. Baseline, then one case per GREATEST input of the view's updated_at.
-- ---------------------------------------------------------------------------
SELECT pg_temp.backdate();
SELECT pg_temp.assert_parity('baseline: nothing moved', 0);

-- e: an entry of the show
SELECT pg_temp.backdate();
UPDATE public.entries SET armband = '901' WHERE id = '00000000-0000-0000-0000-000000136062';
SELECT pg_temp.assert_parity('entry updated', 1);

-- e: an entry soft-deleted
SELECT pg_temp.backdate();
UPDATE public.entries SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000136061';
SELECT pg_temp.assert_parity('entry soft-deleted', 2);
UPDATE public.entries SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-000000136061';

-- c: the class (all three entries share it)
SELECT pg_temp.backdate();
UPDATE public.classes SET name = 'Container Novice (edited)'
WHERE id = '00000000-0000-0000-0000-000000136040';
SELECT pg_temp.assert_parity('class updated', 3);

-- held_trial: the trial
SELECT pg_temp.backdate();
UPDATE public.trials SET name = 'MYK9-3264 Trial (edited)'
WHERE id = '00000000-0000-0000-0000-000000136030';
SELECT pg_temp.assert_parity('trial updated', 3);

-- sh: the show (show-wide: no id restriction)
SELECT pg_temp.backdate();
UPDATE public.shows SET name = 'MYK9-3264 Show (edited)'
WHERE id = '00000000-0000-0000-0000-000000136020';
SELECT pg_temp.assert_parity('show updated', 3);

-- show_vis (show-wide)
SELECT pg_temp.backdate();
UPDATE public.show_visibility_settings SET results_private = true
WHERE show_id = '00000000-0000-0000-0000-000000136020';
SELECT pg_temp.assert_parity('show visibility settings', 3);

-- trial_vis
SELECT pg_temp.backdate();
UPDATE public.trial_visibility_overrides SET placement_timing = 'class_complete', updated_at = now()
WHERE trial_id = '00000000-0000-0000-0000-000000136030';
SELECT pg_temp.assert_parity('trial visibility override', 3);

-- class_vis
SELECT pg_temp.backdate();
UPDATE public.class_visibility_overrides SET placement_timing = 'class_complete', updated_at = now()
WHERE class_id = '00000000-0000-0000-0000-000000136040';
SELECT pg_temp.assert_parity('class visibility override', 3);

-- d: a dog of the show (one entry)
SELECT pg_temp.backdate();
UPDATE public.dogs SET call_name = 'Bravo2' WHERE id = '00000000-0000-0000-0000-000000136052';
SELECT pg_temp.assert_parity('dog updated', 1);

-- consent: the three tied roles' people rows
SELECT pg_temp.backdate();
UPDATE public.people SET first_name = 'Ownerx' WHERE id = '00000000-0000-0000-0000-000000136011';
SELECT pg_temp.assert_parity('people: dog owner', 1);

SELECT pg_temp.backdate();
UPDATE public.people SET first_name = 'Cox' WHERE id = '00000000-0000-0000-0000-000000136019';
SELECT pg_temp.assert_parity('people: dog co-owner', 1);

SELECT pg_temp.backdate();
UPDATE public.people SET first_name = 'Handlerx' WHERE id = '00000000-0000-0000-0000-000000136013';
SELECT pg_temp.assert_parity('people: entry handler', 1);

-- consent: the three tied roles' exhibitor_profiles rows
SELECT pg_temp.backdate();
UPDATE public.exhibitor_profiles SET results_public = true
WHERE auth_user_id = '00000000-0000-0000-0000-000000136111';
SELECT pg_temp.assert_parity('exhibitor_profiles: dog owner', 1);

SELECT pg_temp.backdate();
UPDATE public.exhibitor_profiles SET results_public = true
WHERE auth_user_id = '00000000-0000-0000-0000-000000136119';
SELECT pg_temp.assert_parity('exhibitor_profiles: dog co-owner', 1);

SELECT pg_temp.backdate();
UPDATE public.exhibitor_profiles SET results_public = true
WHERE auth_user_id = '00000000-0000-0000-0000-000000136113';
SELECT pg_temp.assert_parity('exhibitor_profiles: entry handler', 1);

-- A person and a profile tied to NO entry of the show move nothing.
SELECT pg_temp.backdate();
UPDATE public.people SET first_name = 'Outsiderx' WHERE id = '00000000-0000-0000-0000-000000136017';
SELECT pg_temp.assert_parity('a person tied to no entry of the show moved', 0);

SELECT pg_temp.backdate();
UPDATE public.exhibitor_profiles SET results_public = true
WHERE auth_user_id = '00000000-0000-0000-0000-000000136117';
SELECT pg_temp.assert_parity('a profile tied to no entry of the show moved', 0);

-- epoch (global: no id restriction)
SELECT pg_temp.backdate();
UPDATE private.results_privacy_epoch SET updated_at = now();
SELECT pg_temp.assert_parity('privacy epoch', 3);

-- The caller's own role set (MYK9-1476) moves every row THAT caller reads.
SELECT pg_temp.backdate();
UPDATE private.user_access_epoch SET changed_at = now();
SELECT pg_temp.assert_parity('caller access epoch', NULL);

-- Several inputs at once, each reaching a different entry.
SELECT pg_temp.backdate();
UPDATE public.entries SET armband = '902' WHERE id = '00000000-0000-0000-0000-000000136061';
UPDATE public.dogs SET call_name = 'Bravo3' WHERE id = '00000000-0000-0000-0000-000000136052';
SELECT pg_temp.assert_parity('entry and dog moved together', 2);

-- A change in ANOTHER show moves nothing here.
SELECT pg_temp.backdate();
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000136021', 'MYK9-3264 Other Show', 'AKC',
        current_date, current_date + 1, '00000000-0000-0000-0000-000000136002', 'published');
SELECT pg_temp.assert_parity('another show changed', 0);

-- ---------------------------------------------------------------------------
-- 4. A watermark in the middle of a delta: only the later rows, still equal to the view.
-- ---------------------------------------------------------------------------
SELECT pg_temp.backdate();
DO $$
DECLARE
  want jsonb;
  got jsonb;
  mid timestamptz;
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.entries SET updated_at = '2026-01-01 00:00:00.100001+00'
  WHERE id = '00000000-0000-0000-0000-000000136061';
  UPDATE public.entries SET updated_at = '2026-01-01 00:00:00.200002+00'
  WHERE id = '00000000-0000-0000-0000-000000136062';
  UPDATE public.entries SET updated_at = '2026-01-01 00:00:00.200002+00'
  WHERE id = '00000000-0000-0000-0000-000000136063';
  SET LOCAL session_replication_role = origin;
  mid := '2026-01-01 00:00:00.100+00';
  want := pg_temp.view_rows('secretary', mid);
  got := pg_temp.fn_rows('secretary', mid);
  IF jsonb_array_length(want) <> 3 OR got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL 4 mid-delta watermark: want % got %', want, got;
  END IF;
  want := pg_temp.view_rows('secretary', '2026-01-01 00:00:00.150+00');
  got := pg_temp.fn_rows('secretary', '2026-01-01 00:00:00.150+00', 1);
  IF jsonb_array_length(want) <> 2 OR got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL 4 later watermark with 1-row paging (equal updated_at ties): want % got %', want, got;
  END IF;
  RAISE NOTICE 'PASS 4 mid-delta watermarks and equal-updated_at ties page like the view';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. NULL show is []; the limit is clamped.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.act_as('00000000-0000-0000-0000-000000136114');
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.entry_results_delta(NULL, now())::jsonb IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'FAIL 5 a NULL show must return []';
  END IF;
  IF jsonb_array_length(public.entry_results_delta('00000000-0000-0000-0000-000000136020', '2001-01-01', NULL, NULL, 0)::jsonb) <> 1 THEN
    RAISE EXCEPTION 'FAIL 5 a limit of 0 must clamp to 1 row';
  END IF;
  IF jsonb_array_length(public.entry_results_delta('00000000-0000-0000-0000-000000136020', '2001-01-01', NULL, NULL, 100000)::jsonb) <> 3 THEN
    RAISE EXCEPTION 'FAIL 5 a huge limit must clamp to 1000 and return all 3 rows';
  END IF;
  IF jsonb_array_length(public.entry_results_delta('00000000-0000-0000-0000-000000136020', NULL)::jsonb) <> 3 THEN
    RAISE EXCEPTION 'FAIL 5 a NULL watermark must read the whole show';
  END IF;
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS 5 NULL show, limit clamp and NULL watermark';
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Results stay masked: the same unrelated exhibitor sees the same NULLed result columns in the
--    function's rows as in the view's.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r jsonb;
BEGIN
  r := pg_temp.fn_rows('show exhibitor (not tied to A)', '2001-01-01');
  SELECT e INTO r FROM jsonb_array_elements(r) e
  WHERE e ->> 'id' = '00000000-0000-0000-0000-000000136061';
  IF r IS NULL THEN
    RAISE EXCEPTION 'FAIL 7 fixture: the show exhibitor cannot read entry A';
  END IF;
  IF r -> 'result_status' <> 'null'::jsonb OR r -> 'final_placement' <> 'null'::jsonb
     OR r -> 'search_time_seconds' <> 'null'::jsonb OR r -> 'total_score' <> 'null'::jsonb
     OR (r -> 'results_private') IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'FAIL 7 an unreleased result is visible through entry_results_delta: %', r;
  END IF;
  RAISE NOTICE 'PASS 7 unreleased results stay masked in the function''s rows';
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. The narrowing itself (parity alone would also pass if every read scanned the whole show).
--    private.entry_results_delta_ids is the id set the page read is restricted to: exactly the
--    moved entries for an entry-level change, NULL (no restriction) for a show-wide one. And the
--    public function must actually go through it (pg_stat_xact_user_functions counts the call).
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.ids_for(p_since timestamptz) RETURNS uuid[] LANGUAGE plpgsql AS $$
DECLARE
  r uuid[];
BEGIN
  PERFORM pg_temp.act_as('00000000-0000-0000-0000-000000136114');
  r := private.entry_results_delta_ids('00000000-0000-0000-0000-000000136020', p_since);
  RETURN r;
END;
$$;

SELECT pg_temp.backdate();
DO $$
BEGIN
  IF pg_temp.ids_for('2001-01-01') IS DISTINCT FROM '{}'::uuid[] THEN
    RAISE EXCEPTION 'FAIL 8 nothing moved must give an empty id set, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;

UPDATE public.entries SET armband = '903' WHERE id = '00000000-0000-0000-0000-000000136062';
DO $$
BEGIN
  IF pg_temp.ids_for('2001-01-01') IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000136062']::uuid[] THEN
    RAISE EXCEPTION 'FAIL 8 one edited entry must give exactly that entry, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;

SELECT pg_temp.backdate();
UPDATE public.dogs SET call_name = 'Bravo4' WHERE id = '00000000-0000-0000-0000-000000136052';
DO $$
BEGIN
  IF pg_temp.ids_for('2001-01-01') IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000136062']::uuid[] THEN
    RAISE EXCEPTION 'FAIL 8 one edited dog must give exactly its entry, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;

SELECT pg_temp.backdate();
UPDATE public.classes SET name = 'Container Novice (again)' WHERE id = '00000000-0000-0000-0000-000000136040';
DO $$
BEGIN
  IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 'FAIL 8 an edited class must give its three entries, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;

SELECT pg_temp.backdate();
UPDATE public.shows SET name = 'MYK9-3264 Show (again)' WHERE id = '00000000-0000-0000-0000-000000136020';
DO $$
BEGIN
  IF pg_temp.ids_for('2001-01-01') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 8 a show-wide change must give NULL (no restriction), got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;

-- The client roles cannot call the helper, and the public function calls it exactly once.
DO $$
DECLARE
  n_calls bigint;
  before_calls bigint;
BEGIN
  IF has_function_privilege('authenticated', 'private.entry_results_delta_ids(uuid, timestamptz)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.entry_results_delta_ids(uuid, timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 8 a client role can EXECUTE private.entry_results_delta_ids';
  END IF;
  SET LOCAL track_functions = 'all';
  -- A delta, not the transaction total: the earlier cases already called the helper.
  SELECT COALESCE(sum(f.calls), 0) INTO before_calls
  FROM pg_stat_xact_user_functions f
  WHERE f.funcid = 'private.entry_results_delta_ids(uuid, timestamptz)'::regprocedure;
  PERFORM pg_temp.act_as('00000000-0000-0000-0000-000000136114');
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.entry_results_delta('00000000-0000-0000-0000-000000136020', '2001-01-01');
  EXECUTE 'RESET ROLE';
  SELECT COALESCE(sum(f.calls), 0) - before_calls INTO n_calls
  FROM pg_stat_xact_user_functions f
  WHERE f.funcid = 'private.entry_results_delta_ids(uuid, timestamptz)'::regprocedure;
  IF n_calls IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL 8 entry_results_delta must read through the id set exactly once, calls=%', n_calls;
  END IF;
  RAISE NOTICE 'PASS 8 the id set is exactly the moved entries (NULL when show-wide) and the page read goes through it';
END;
$$;

-- MYK9-3333: a score's class progress rollup must not move the class's entries.
-- refresh_class_scoring_state rewrites scored_count / status / is_scoring_finalized / actual_*;
-- those are not inputs of the view, so they move the class row (replication of classes) but no
-- entry row. A class column the view DOES read still moves every entry of the class.
SELECT pg_temp.backdate();
UPDATE public.classes
SET scored_count = 2, status = 'in_progress', is_scoring_finalized = false,
    actual_start_time = now()
WHERE id = '00000000-0000-0000-0000-000000136040';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.classes
    WHERE id = '00000000-0000-0000-0000-000000136040' AND updated_at > '2001-01-01'
  ) THEN
    RAISE EXCEPTION 'FAIL 9 the rollup must still move classes.updated_at (class replication)';
  END IF;
  IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL 9 a rollup-only class update must move no entry, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;
SELECT pg_temp.assert_parity('class rollup only', 0);

-- The one scored dog is an entry update: exactly that entry moves, with the rollup alongside.
SELECT pg_temp.backdate();
UPDATE public.entries SET judge_notes = 'MYK9-3333' WHERE id = '00000000-0000-0000-0000-000000136061';
UPDATE public.classes SET scored_count = 3 WHERE id = '00000000-0000-0000-0000-000000136040';
DO $$
BEGIN
  IF pg_temp.ids_for('2001-01-01') IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000136061']::uuid[] THEN
    RAISE EXCEPTION 'FAIL 9 one scored entry plus the rollup must give exactly that entry, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;
SELECT pg_temp.assert_parity('one score plus rollup', 1);

-- Every class column the view reads still moves the whole class.
SELECT pg_temp.backdate();
UPDATE public.classes SET level = 'Advanced' WHERE id = '00000000-0000-0000-0000-000000136040';
SELECT pg_temp.assert_parity('class level', 3);
DO $$ BEGIN IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'FAIL 9 class level must move the class entries, got %', pg_temp.ids_for('2001-01-01'); END IF; END; $$;
SELECT pg_temp.backdate();
UPDATE public.classes SET element = 'Interior' WHERE id = '00000000-0000-0000-0000-000000136040';
SELECT pg_temp.assert_parity('class element', 3);
DO $$ BEGIN IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'FAIL 9 class element must move the class entries, got %', pg_temp.ids_for('2001-01-01'); END IF; END; $$;
SELECT pg_temp.backdate();
UPDATE public.classes SET results_released_at = now() WHERE id = '00000000-0000-0000-0000-000000136040';
SELECT pg_temp.assert_parity('class posted', 3);
DO $$ BEGIN IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'FAIL 9 class posted must move the class entries, got %', pg_temp.ids_for('2001-01-01'); END IF; END; $$;
SELECT pg_temp.backdate();
UPDATE public.classes SET results_released_at = NULL WHERE id = '00000000-0000-0000-0000-000000136040';
SELECT pg_temp.assert_parity('class unposted', 3);
DO $$ BEGIN IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'FAIL 9 class unposted must move the class entries, got %', pg_temp.ids_for('2001-01-01'); END IF; END; $$;

-- A rollup after a stamped class keeps the stamp as it was (not restamped, not reset). now() is
-- fixed inside a transaction, so seed a distinct historical stamp rather than comparing now().
DO $$
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.classes SET results_inputs_updated_at = '2002-02-02'
  WHERE id = '00000000-0000-0000-0000-000000136040';
  SET LOCAL session_replication_role = origin;
  UPDATE public.classes SET scored_count = 0 WHERE id = '00000000-0000-0000-0000-000000136040';
  IF (SELECT results_inputs_updated_at FROM public.classes
      WHERE id = '00000000-0000-0000-0000-000000136040') IS DISTINCT FROM '2002-02-02'::timestamptz THEN
    RAISE EXCEPTION 'FAIL 9 a rollup update must carry the results-inputs stamp forward';
  END IF;
END;
$$;

-- A client-written stamp is discarded (no pushing the watermark ahead).
UPDATE public.classes SET results_inputs_updated_at = now() + interval '1 year'
WHERE id = '00000000-0000-0000-0000-000000136040';
DO $$
BEGIN
  IF (SELECT results_inputs_updated_at FROM public.classes
      WHERE id = '00000000-0000-0000-0000-000000136040') IS DISTINCT FROM '2002-02-02'::timestamptz THEN
    RAISE EXCEPTION 'FAIL 9 a client-written results stamp must be discarded';
  END IF;
END;
$$;

-- A class inserted with a client-written stamp starts with none.
INSERT INTO public.classes (id, trial_id, name, status, results_inputs_updated_at)
VALUES ('00000000-0000-0000-0000-000000136049', '00000000-0000-0000-0000-000000136030',
        'MYK9-3333 stamp insert', 'upcoming', now() + interval '1 year');
DO $$
BEGIN
  IF (SELECT results_inputs_updated_at FROM public.classes
      WHERE id = '00000000-0000-0000-0000-000000136049') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 9 a client-written results stamp on INSERT must be discarded';
  END IF;
END;
$$;

-- Who may see scores is an input of the view: a judge assignment revoked or granted moves the
-- class's entries (the touch writes the stamp), and the exact ids are the class's three entries.
SELECT pg_temp.backdate();
DELETE FROM public.judge_assignments WHERE id = '00000000-0000-0000-0000-000000136071';
DO $$
BEGIN
  IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 'FAIL 9 a revoked judge assignment must move the class entries, got %', pg_temp.ids_for('2001-01-01');
  END IF;
END;
$$;
SELECT pg_temp.assert_parity('judge assignment revoked', 3);
SELECT pg_temp.backdate();
INSERT INTO public.judge_assignments (id, person_id, show_id, trial_id, class_id, status)
VALUES ('00000000-0000-0000-0000-000000136071', '00000000-0000-0000-0000-000000136015',
        '00000000-0000-0000-0000-000000136020', '00000000-0000-0000-0000-000000136030',
        '00000000-0000-0000-0000-000000136040', 'confirmed');
DO $$
BEGIN
  IF cardinality(pg_temp.ids_for('2001-01-01')) IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 'FAIL 9 a granted judge assignment must move the class entries, got %', pg_temp.ids_for('2001-01-01');
  END IF;
  RAISE NOTICE 'PASS 9 a rollup moves the class row but no entry; view-read class columns and judge assignments still move every entry';
END;
$$;

ROLLBACK;
