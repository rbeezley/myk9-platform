-- MYK9-3356: a cancelled show that had been public is readable by a signed-out visitor and an
-- ordinary exhibitor; a draft that was cancelled is not; neither can be entered.
--
--   0. first_public_at is stamped by the server only
--   1. anon reads the once-public cancelled show, its trial, class and judge; never the draft
--   2. anon reads no entry of either
--   3. an ordinary exhibitor reads the same two ways
--   4. an exhibitor cannot add an entry or a wait-list row; the show's manager still can
--
-- Fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000003356001', 'MYK9-3356 Club');

INSERT INTO public.people (id, first_name, last_name, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000003356010', 'Site', 'Admin', '00000000-0000-0000-0000-000003356100'),
  ('00000000-0000-0000-0000-000003356011', 'Plain', 'Exhibitor', '00000000-0000-0000-0000-000003356101'),
  ('00000000-0000-0000-0000-000003356012', 'Ring', 'Judge', NULL);

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003356010', id, true, '00000000-0000-0000-0000-000003356100'
  FROM public.roles WHERE name = 'site_admin';

-- A show inserted already published is stamped too.
SAVEPOINT direct_publish;
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000003356061', 'MYK9-3356 Direct', 'AKC', current_date + 30,
        current_date + 30, '00000000-0000-0000-0000-000003356001', 'published');
DO $$
BEGIN
  IF (SELECT first_public_at FROM public.shows WHERE id = '00000000-0000-0000-0000-000003356061') IS NULL THEN
    RAISE EXCEPTION 'FAIL stamp: a published insert was not stamped';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT direct_publish;

-- 21 is a draft that is published and later cancelled (the usual path); 31 a cancelled draft.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status, first_public_at)
VALUES
  ('00000000-0000-0000-0000-000003356021', 'MYK9-3356 Public', 'AKC', current_date + 30,
   current_date + 30, '00000000-0000-0000-0000-000003356001', 'draft', NULL),
  ('00000000-0000-0000-0000-000003356031', 'MYK9-3356 Draft', 'AKC', current_date + 30,
   current_date + 30, '00000000-0000-0000-0000-000003356001', 'draft', now());

DO $$
BEGIN
  IF (SELECT first_public_at FROM public.shows WHERE id = '00000000-0000-0000-0000-000003356021') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL stamp: a draft was stamped';
  END IF;
END $$;

UPDATE public.shows SET status = 'published' WHERE id = '00000000-0000-0000-0000-000003356021';

DO $$
BEGIN
  IF (SELECT first_public_at FROM public.shows WHERE id = '00000000-0000-0000-0000-000003356021') IS NULL THEN
    RAISE EXCEPTION 'FAIL stamp: publishing a draft did not stamp it';
  END IF;
  IF (SELECT first_public_at FROM public.shows WHERE id = '00000000-0000-0000-0000-000003356031') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL stamp: a caller set first_public_at on a draft';
  END IF;
END $$;

INSERT INTO public.trials (id, show_id, name, date) VALUES
  ('00000000-0000-0000-0000-000003356022', '00000000-0000-0000-0000-000003356021', 'T', current_date + 30),
  ('00000000-0000-0000-0000-000003356032', '00000000-0000-0000-0000-000003356031', 'T', current_date + 30);
INSERT INTO public.classes (id, trial_id, name, status) VALUES
  ('00000000-0000-0000-0000-000003356023', '00000000-0000-0000-0000-000003356022', 'Container Novice', 'upcoming'),
  ('00000000-0000-0000-0000-000003356033', '00000000-0000-0000-0000-000003356032', 'Container Novice', 'upcoming');
INSERT INTO public.judge_assignments (person_id, show_id, class_id, status, confirmed_at) VALUES
  ('00000000-0000-0000-0000-000003356012', '00000000-0000-0000-0000-000003356021',
   '00000000-0000-0000-0000-000003356023', 'confirmed', now()),
  ('00000000-0000-0000-0000-000003356012', '00000000-0000-0000-0000-000003356031',
   '00000000-0000-0000-0000-000003356033', 'confirmed', now());

INSERT INTO public.dogs (id, name, call_name, breed, owner_id) VALUES
  ('00000000-0000-0000-0000-000003356041', 'MYK9-3356 One', 'One', 'Beagle', '00000000-0000-0000-0000-000003356011'),
  ('00000000-0000-0000-0000-000003356042', 'MYK9-3356 Two', 'Two', 'Beagle', '00000000-0000-0000-0000-000003356011');
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary) VALUES
  ('00000000-0000-0000-0000-000003356041', 'AKC', 'SR3356001', true),
  ('00000000-0000-0000-0000-000003356042', 'AKC', 'SR3356002', true);

ALTER TABLE public.entries DISABLE TRIGGER trg_entries_require_dog_registration;
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband)
VALUES ('00000000-0000-0000-0000-000003356051', '00000000-0000-0000-0000-000003356041',
        '00000000-0000-0000-0000-000003356023', '00000000-0000-0000-0000-000003356021',
        '00000000-0000-0000-0000-000003356022', 'confirmed', '1');

UPDATE public.shows SET status = 'cancelled'
 WHERE id IN ('00000000-0000-0000-0000-000003356021', '00000000-0000-0000-0000-000003356031');
-- A later write cannot clear or forge the stamp.
UPDATE public.shows SET first_public_at = NULL WHERE id = '00000000-0000-0000-0000-000003356021';
UPDATE public.shows SET first_public_at = now() WHERE id = '00000000-0000-0000-0000-000003356031';

CREATE OR REPLACE FUNCTION pg_temp.assert_reads(p_who text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_shows uuid[];
  v_count integer;
BEGIN
  SELECT array_agg(id) INTO v_shows FROM public.shows
   WHERE id IN ('00000000-0000-0000-0000-000003356021', '00000000-0000-0000-0000-000003356031');
  IF v_shows IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000003356021'::uuid] THEN
    RAISE EXCEPTION 'FAIL % shows: %', p_who, v_shows;
  END IF;
  SELECT count(*) INTO v_count FROM public.trials
   WHERE id IN ('00000000-0000-0000-0000-000003356022', '00000000-0000-0000-0000-000003356032');
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL % trials: %', p_who, v_count; END IF;
  SELECT count(*) INTO v_count FROM public.classes
   WHERE id IN ('00000000-0000-0000-0000-000003356023', '00000000-0000-0000-0000-000003356033');
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL % classes: %', p_who, v_count; END IF;
  SELECT count(*) INTO v_count FROM public.judge_assignments
   WHERE show_id IN ('00000000-0000-0000-0000-000003356021', '00000000-0000-0000-0000-000003356031');
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL % judge_assignments: %', p_who, v_count; END IF;
  SELECT count(*) INTO v_count FROM public.get_shows_judges(ARRAY[
    '00000000-0000-0000-0000-000003356021'::uuid, '00000000-0000-0000-0000-000003356031'::uuid]);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL % get_shows_judges: %', p_who, v_count; END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.assert_reads(text) TO anon, authenticated;

SET LOCAL ROLE anon;
SELECT pg_temp.assert_reads('anon');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.entries WHERE id = '00000000-0000-0000-0000-000003356051') THEN
    RAISE EXCEPTION 'FAIL anon reads an entry of a cancelled show';
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003356101', true),
       set_config('request.jwt.claims',
         '{"sub":"00000000-0000-0000-0000-000003356101","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_reads('exhibitor');
RESET ROLE;

-- 4. The exhibitor's claims still apply; the writes run as the owner so only the trigger refuses.
DO $$
DECLARE
  v_hint text;
BEGIN
  BEGIN
    INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband)
    VALUES ('00000000-0000-0000-0000-000003356052', '00000000-0000-0000-0000-000003356042',
            '00000000-0000-0000-0000-000003356023', '00000000-0000-0000-0000-000003356021',
            '00000000-0000-0000-0000-000003356022', 'submitted', '2');
    RAISE EXCEPTION 'FAIL an exhibitor entered a cancelled show';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF v_hint IS DISTINCT FROM 'show_cancelled' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.waitlist_entries (class_id, dog_id, exhibitor_id, position)
    VALUES ('00000000-0000-0000-0000-000003356023', '00000000-0000-0000-0000-000003356042',
            gen_random_uuid(), 1);
    RAISE EXCEPTION 'FAIL an exhibitor joined the wait list of a cancelled show';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF v_hint IS DISTINCT FROM 'show_cancelled' THEN RAISE; END IF;
  END;
END $$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003356100', true),
       set_config('request.jwt.claims',
         '{"sub":"00000000-0000-0000-0000-000003356100","role":"authenticated"}', true);
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband)
VALUES ('00000000-0000-0000-0000-000003356053', '00000000-0000-0000-0000-000003356042',
        '00000000-0000-0000-0000-000003356023', '00000000-0000-0000-0000-000003356021',
        '00000000-0000-0000-0000-000003356022', 'confirmed', '3');

ROLLBACK;
