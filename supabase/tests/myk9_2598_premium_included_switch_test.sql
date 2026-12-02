-- MYK9-2598 behavioral contract for 20261202214300_myk9_2598_premium_included_switch.sql.
--
-- With platform_settings.premium_included ON, a plain account (no paid tier, no
-- grant) can INSERT and UPDATE its own dog's records in all ten Premium tables,
-- and ownership is not weakened. With it OFF, the same account is refused, as
-- before. The helper stays caller-scoped and the moved body is not executable by
-- any client role. A missing settings row reads as off. All fixtures roll back.
--
-- Plan: docs/plan-premium-free-at-launch.md (Testing, SQL).

BEGIN;

-- ---------------------------------------------------------------------------
-- Fixtures: a plain owner and an unrelated account, each with one dog.
-- People are seeded unlinked first so handle_new_user() adopts them by email.
-- ---------------------------------------------------------------------------
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id, created_at)
VALUES
  ('00000000-0000-0000-0000-000000259811','Incl','Owner','myk9-2598-owner@example.test',NULL, now()),
  ('00000000-0000-0000-0000-000000259812','Incl','Other','myk9-2598-other@example.test',NULL, now());

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000259801','00000000-0000-0000-0000-000000000000',
   'authenticated','authenticated','myk9-2598-owner@example.test','',now(),now(),now(),'{}','{}',false,false,false),
  ('00000000-0000-0000-0000-000000259802','00000000-0000-0000-0000-000000000000',
   'authenticated','authenticated','myk9-2598-other@example.test','',now(),now(),now(),'{}','{}',false,false,false);

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES
  ('00000000-0000-0000-0000-000000259851','Incl Owner Dog','Rex','Labrador','00000000-0000-0000-0000-000000259811'),
  ('00000000-0000-0000-0000-000000259852','Incl Other Dog','Max','Beagle','00000000-0000-0000-0000-000000259812');

-- Reproduce the client table privileges a clean CI database may lack. Rolled back.
GRANT SELECT ON public.dogs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON
  public.vaccinations, public.medications, public.allergies, public.vet_visits,
  public.ofa_screenings, public.genetic_screenings, public.training_journal_entries,
  public.training_milestones, public.pedigree_ancestors, public.manual_results
  TO authenticated;

-- Precondition: the fixture owner holds no paid tier and no grant.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.exhibitor_profiles
    WHERE person_id = '00000000-0000-0000-0000-000000259811'
      AND subscription_tier IN ('premium', 'pro')
  ) OR EXISTS (
    SELECT 1 FROM public.subscription_entitlement_grants
    WHERE person_id = '00000000-0000-0000-0000-000000259811'
  ) THEN
    RAISE EXCEPTION 'FAIL precondition: fixture owner must be a plain account';
  END IF;
END;
$$;

-- One INSERT per Premium table, for a given dog and owner. Raises on refusal.
CREATE TEMP TABLE premium_writes (tbl text PRIMARY KEY, ins text, upd text) ON COMMIT DROP;
GRANT ALL ON premium_writes TO PUBLIC;
INSERT INTO premium_writes (tbl, ins, upd) VALUES
  ('vaccinations',
   $q$INSERT INTO public.vaccinations (dog_id, vaccine_name, date_administered) VALUES (%L, 'Rabies', current_date)$q$,
   $q$UPDATE public.vaccinations SET vaccine_name = 'Rabies 3yr' WHERE dog_id = %L$q$),
  ('medications',
   $q$INSERT INTO public.medications (dog_id, medication_name) VALUES (%L, 'Heartgard')$q$,
   $q$UPDATE public.medications SET medication_name = 'Heartgard Plus' WHERE dog_id = %L$q$),
  ('allergies',
   $q$INSERT INTO public.allergies (dog_id, allergen) VALUES (%L, 'Chicken')$q$,
   $q$UPDATE public.allergies SET allergen = 'Beef' WHERE dog_id = %L$q$),
  ('vet_visits',
   $q$INSERT INTO public.vet_visits (dog_id, visit_date, reason) VALUES (%L, current_date, 'Checkup')$q$,
   $q$UPDATE public.vet_visits SET reason = 'Annual checkup' WHERE dog_id = %L$q$),
  ('ofa_screenings',
   $q$INSERT INTO public.ofa_screenings (dog_id, owner_id, test_type, test_date) VALUES (%L, %L, 'hips', current_date)$q$,
   $q$UPDATE public.ofa_screenings SET test_type = 'elbows' WHERE dog_id = %L$q$),
  ('genetic_screenings',
   $q$INSERT INTO public.genetic_screenings (dog_id, owner_id, provider, test_date) VALUES (%L, %L, 'Embark', current_date)$q$,
   $q$UPDATE public.genetic_screenings SET provider = 'Wisdom' WHERE dog_id = %L$q$),
  ('training_journal_entries',
   $q$INSERT INTO public.training_journal_entries (dog_id, owner_id, title) VALUES (%L, %L, 'Container search')$q$,
   $q$UPDATE public.training_journal_entries SET title = 'Interior search' WHERE dog_id = %L$q$),
  ('training_milestones',
   $q$INSERT INTO public.training_milestones (dog_id, owner_id, title) VALUES (%L, %L, 'First odor')$q$,
   $q$UPDATE public.training_milestones SET title = 'First find' WHERE dog_id = %L$q$),
  ('pedigree_ancestors',
   $q$INSERT INTO public.pedigree_ancestors (dog_id, owner_id, position, registered_name) VALUES (%L, %L, 'sire', 'Sire Name')$q$,
   $q$UPDATE public.pedigree_ancestors SET registered_name = 'Sire Renamed' WHERE dog_id = %L$q$),
  ('manual_results',
   $q$INSERT INTO public.manual_results (dog_id, owner_id, organization, show_name, trial_date, element, level) VALUES (%L, %L, 'AKC', 'Test Trial', current_date, 'Containers', 'Novice')$q$,
   $q$UPDATE public.manual_results SET show_name = 'Renamed Trial' WHERE dog_id = %L$q$);

-- Builds the INSERT for a table: tables with owner_id take (dog, owner); others (dog).
-- owner_id on those six tables is the auth user id (auth.uid()), not people.id.
CREATE FUNCTION pg_temp.ins_sql(p_tbl text, p_dog uuid, p_owner uuid) RETURNS text
LANGUAGE sql AS $$
  SELECT CASE WHEN w.ins LIKE '%owner_id%' THEN format(w.ins, p_dog, p_owner)
              ELSE format(w.ins, p_dog) END
  FROM premium_writes w WHERE w.tbl = p_tbl;
$$;

-- ---------------------------------------------------------------------------
-- A. Switch OFF: the plain owner is refused in every table (paid mode, unchanged)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET premium_included = false WHERE id = true;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000259801', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000259801","role":"authenticated"}', true);

DO $$
DECLARE r record; v_refused int := 0;
BEGIN
  IF public.has_effective_premium_access(public.get_my_person_id()) THEN
    RAISE EXCEPTION 'FAIL switch off: plain account resolved as Premium';
  END IF;
  FOR r IN SELECT tbl FROM premium_writes ORDER BY tbl LOOP
    BEGIN
      EXECUTE pg_temp.ins_sql(r.tbl, '00000000-0000-0000-0000-000000259851',
                              '00000000-0000-0000-0000-000000259801');
      RAISE EXCEPTION 'FAIL switch off: plain owner inserted into %', r.tbl;
    EXCEPTION WHEN insufficient_privilege THEN
      v_refused := v_refused + 1;
    END;
  END LOOP;
  IF v_refused <> 10 THEN
    RAISE EXCEPTION 'FAIL switch off: expected 10 refusals, got %', v_refused;
  END IF;
  RAISE NOTICE 'PASS switch off: plain owner refused in all ten Premium tables';
END;
$$;

-- ---------------------------------------------------------------------------
-- B. Switch ON: the plain owner can insert and update in every table
-- ---------------------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET premium_included = true WHERE id = true;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000259801', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000259801","role":"authenticated"}', true);

DO $$
DECLARE r record; v_rows int;
BEGIN
  IF NOT public.has_effective_premium_access(public.get_my_person_id()) THEN
    RAISE EXCEPTION 'FAIL switch on: plain account did not resolve as Premium';
  END IF;
  FOR r IN SELECT tbl, upd FROM premium_writes ORDER BY tbl LOOP
    EXECUTE pg_temp.ins_sql(r.tbl, '00000000-0000-0000-0000-000000259851',
                            '00000000-0000-0000-0000-000000259801');
    EXECUTE format(r.upd, '00000000-0000-0000-0000-000000259851');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION 'FAIL switch on: update on % touched % rows (expected 1)', r.tbl, v_rows;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS switch on: plain owner inserted and updated in all ten Premium tables';
END;
$$;

-- C. Switch ON: ownership is not weakened — no write to another person's dog.
-- The record owner stays the caller's own auth user id, so only the dog differs:
-- a refusal here proves the dog check, not the owner_id check.
DO $$
DECLARE r record; v_refused int := 0;
BEGIN
  FOR r IN SELECT tbl FROM premium_writes ORDER BY tbl LOOP
    BEGIN
      EXECUTE pg_temp.ins_sql(r.tbl, '00000000-0000-0000-0000-000000259852',
                              '00000000-0000-0000-0000-000000259801');
      RAISE EXCEPTION 'FAIL switch on: owner wrote to another person''s dog in %', r.tbl;
    EXCEPTION WHEN insufficient_privilege THEN
      v_refused := v_refused + 1;
    END;
  END LOOP;
  IF v_refused <> 10 THEN
    RAISE EXCEPTION 'FAIL switch on: expected 10 ownership refusals, got %', v_refused;
  END IF;
  RAISE NOTICE 'PASS switch on: ownership still refuses writes to another person''s dog';
END;
$$;

-- C2. Switch ON: an UPDATE cannot move the caller's own row onto another person's
-- dog. Uses the rows section B created; only dog_id changes.
DO $$
DECLARE r record; v_refused int := 0;
BEGIN
  FOR r IN SELECT tbl FROM premium_writes WHERE ins LIKE '%owner_id%' ORDER BY tbl LOOP
    BEGIN
      EXECUTE format('UPDATE public.%I SET dog_id = %L WHERE dog_id = %L', r.tbl,
                     '00000000-0000-0000-0000-000000259852',
                     '00000000-0000-0000-0000-000000259851');
      RAISE EXCEPTION 'FAIL switch on: update moved a row in % onto another person''s dog', r.tbl;
    EXCEPTION WHEN insufficient_privilege THEN
      v_refused := v_refused + 1;
    END;
  END LOOP;
  IF v_refused <> 6 THEN
    RAISE EXCEPTION 'FAIL switch on: expected 6 dog-reassignment refusals, got %', v_refused;
  END IF;
  RAISE NOTICE 'PASS switch on: update cannot reassign a row to another person''s dog';
END;
$$;

-- D. Switch ON: the helper stays caller-scoped; the moved body is not client-callable.
DO $$
BEGIN
  IF public.has_effective_premium_access('00000000-0000-0000-0000-000000259812') THEN
    RAISE EXCEPTION 'FAIL switch on: a non-admin learned another person''s Premium';
  END IF;
  RAISE NOTICE 'PASS switch on: asking about another person still returns false';
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.has_effective_premium_access(uuid, timestamptz)', 'execute') THEN
    RAISE EXCEPTION 'FAIL anon can execute has_effective_premium_access';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.has_effective_premium_access(uuid, timestamptz)', 'execute') THEN
    RAISE EXCEPTION 'FAIL authenticated lost execute on has_effective_premium_access';
  END IF;
  IF has_function_privilege('anon', 'public.has_paid_or_granted_premium(uuid, timestamptz)', 'execute')
     OR has_function_privilege('authenticated', 'public.has_paid_or_granted_premium(uuid, timestamptz)', 'execute') THEN
    RAISE EXCEPTION 'FAIL a client role can execute has_paid_or_granted_premium';
  END IF;
  IF NOT has_column_privilege('anon', 'public.platform_settings', 'premium_included', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL anon cannot read platform_settings.premium_included';
  END IF;
  RAISE NOTICE 'PASS grants: helper authenticated-only, moved body no client role, anon reads the switch';
END;
$$;

-- ---------------------------------------------------------------------------
-- E. A missing settings row reads as OFF, and the helper does not error.
-- The singleton is guarded against DELETE; the guard is lifted for this
-- transaction only (rolled back below).
-- ---------------------------------------------------------------------------
ALTER TABLE public.platform_settings DISABLE TRIGGER USER;
DELETE FROM public.platform_settings WHERE id = true;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000259801', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000259801","role":"authenticated"}', true);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.platform_settings) THEN
    RAISE EXCEPTION 'FAIL precondition: settings row still visible';
  END IF;
  IF public.has_effective_premium_access(public.get_my_person_id()) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL missing settings row did not read as off';
  END IF;
  RAISE NOTICE 'PASS missing settings row reads as off without error';
END;
$$;

RESET ROLE;

ROLLBACK;
