-- MYK9-2883 (merge people, phase 1): the person-column map and the merge audit tables.
--
-- 1. Every column that names a person, a sign-in or an exhibitor profile has a merge rule in
--    private.person_merge_column_map, and the map names no column that is gone. This is the CI
--    check that stops a new person column shipping without a rule (plan: "What moves").
-- 2. The check itself works: a new keyed column, a new un-keyed person-named column, a stale
--    map row and a 'moves' column inside a unique key are each reported (negative controls,
--    rolled back). The last is Codex's PR 5046 finding: user_milestones.user_id was 'moves'
--    while its primary key is (user_id, milestone_key).
-- 3. person_merges / person_merge_moves: anon has no privilege, authenticated may only SELECT,
--    and RLS shows rows to a site admin only.
-- 4. Only the merge functions may write people.merged_into_id: an authenticated caller (even a
--    site admin through the API) is refused.
-- 5. The helper function is not callable by anon or authenticated.
--
-- All fixtures roll back.

BEGIN;

-- ============================================================================
-- 1. Every person column is mapped.
-- ============================================================================
DO $$
DECLARE
  v_problems text;
BEGIN
  SELECT string_agg(table_name || '.' || column_name || ' (' || problem || ')', ', ')
    INTO v_problems
  FROM private.person_merge_unmapped_columns();

  IF v_problems IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL person columns without a merge rule in private.person_merge_column_map (add a row in a migration: moves, dedupes, stays or not_person): %', v_problems;
  END IF;
  RAISE NOTICE 'PASS every person column has a merge rule';
END;
$$;

-- ============================================================================
-- 2. Negative controls: the check reports what it should.
-- ============================================================================
CREATE TABLE public.myk9_2883_probe (
  id uuid PRIMARY KEY,
  keyed_owner uuid REFERENCES public.people (id),
  keyed_person uuid REFERENCES public.people (id),
  keyed_sign_in uuid REFERENCES auth.users (id),
  coach_person_id uuid,
  approved_by uuid,
  label text
);
CREATE UNIQUE INDEX myk9_2883_probe_owner_label ON public.myk9_2883_probe (keyed_owner, label);
INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule)
VALUES ('myk9_2883_gone', 'person_id', 'person', 'moves'),
       ('myk9_2883_probe', 'keyed_owner', 'person', 'moves');

DO $$
DECLARE
  v_got text;
  v_want text := 'myk9_2883_gone.person_id:stale: no such person column, '
    || 'myk9_2883_probe.approved_by:unmapped, '
    || 'myk9_2883_probe.coach_person_id:unmapped, '
    || 'myk9_2883_probe.keyed_owner:moves but is in a unique key: make it dedupes, '
    || 'myk9_2883_probe.keyed_person:unmapped, '
    || 'myk9_2883_probe.keyed_sign_in:unmapped';
BEGIN
  SELECT string_agg(table_name || '.' || column_name || ':' || problem, ', ' ORDER BY table_name, column_name)
    INTO v_got
  FROM private.person_merge_unmapped_columns();

  IF v_got IS DISTINCT FROM v_want THEN
    RAISE EXCEPTION 'FAIL unmapped-column check: want [%], got [%]', v_want, v_got;
  END IF;
  RAISE NOTICE 'PASS the check reports a keyed, an un-keyed, a stale and a unique-keyed moves column (and not a text column)';
END;
$$;

DROP TABLE public.myk9_2883_probe;
DELETE FROM private.person_merge_column_map WHERE table_name IN ('myk9_2883_gone', 'myk9_2883_probe');

-- ============================================================================
-- 3. Grants and RLS on the audit tables.
-- ============================================================================
DO $$
DECLARE
  v_table text;
  v_priv text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['public.person_merges', 'public.person_merge_moves'] LOOP
    FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege('anon', v_table, v_priv) THEN
        RAISE EXCEPTION 'FAIL anon holds % on %', v_priv, v_table;
      END IF;
      IF v_priv <> 'SELECT' AND has_table_privilege('authenticated', v_table, v_priv) THEN
        RAISE EXCEPTION 'FAIL authenticated holds % on %', v_priv, v_table;
      END IF;
    END LOOP;
    IF NOT has_table_privilege('authenticated', v_table, 'SELECT') THEN
      RAISE EXCEPTION 'FAIL authenticated cannot SELECT % (the site-admin policy would never apply)', v_table;
    END IF;
    IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = v_table::regclass) THEN
      RAISE EXCEPTION 'FAIL RLS is not enabled and forced on %', v_table;
    END IF;
  END LOOP;

  -- Column-level grants would bypass the table-level REVOKE.
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid IN ('public.person_merges'::regclass, 'public.person_merge_moves'::regclass)
      AND attacl IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'FAIL a column-level grant exists on the person merge tables';
  END IF;

  IF has_table_privilege('anon', 'private.person_merge_column_map', 'SELECT')
     OR has_table_privilege('authenticated', 'private.person_merge_column_map', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL the column map is readable by an API role';
  END IF;
  RAISE NOTICE 'PASS audit tables: no anon privilege, authenticated SELECT only, RLS forced';
END;
$$;

INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000002883010', 'Site', 'Admin', '00000000-0000-0000-0000-000002883100'),
  ('00000000-0000-0000-0000-000002883011', 'Jane', 'Kept', '00000000-0000-0000-0000-000002883101'),
  ('00000000-0000-0000-0000-000002883012', 'Jane', 'Merged', NULL),
  ('00000000-0000-0000-0000-000002883013', 'Plain', 'Exhibitor', '00000000-0000-0000-0000-000002883103');

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002883010', id, true, '00000000-0000-0000-0000-000002883100'
FROM public.roles
WHERE name = 'site_admin';

INSERT INTO public.person_merges (id, kept_person_id, merged_person_id, kept_auth_user_id, merged_by_person_id, reason)
VALUES (
  '00000000-0000-0000-0000-000002883201',
  '00000000-0000-0000-0000-000002883011',
  '00000000-0000-0000-0000-000002883012',
  '00000000-0000-0000-0000-000002883101',
  '00000000-0000-0000-0000-000002883010',
  'MYK9-2883 fixture'
);
INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action, old_value, new_value, row_hash)
VALUES (
  '00000000-0000-0000-0000-000002883201', 1, 'dogs', 'fixture-row', 'owner_id', 'move',
  '00000000-0000-0000-0000-000002883012', '00000000-0000-0000-0000-000002883011',
  md5('fixture')
);

-- 3a. A site admin reads both tables.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002883100', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM public.person_merges) <> 1
     OR (SELECT count(*) FROM public.person_merge_moves) <> 1 THEN
    RAISE EXCEPTION 'FAIL a site admin cannot read the merge audit';
  END IF;
  RAISE NOTICE 'PASS a site admin reads the merge audit';
END;
$$;

-- 4. Even a site admin cannot set merged_into_id through the API.
DO $$
BEGIN
  BEGIN
    UPDATE public.people
       SET merged_into_id = '00000000-0000-0000-0000-000002883011'
     WHERE id = '00000000-0000-0000-0000-000002883012';
    RAISE EXCEPTION 'FAIL an authenticated caller set people.merged_into_id';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'merged_into_id can only be changed%' THEN
      RAISE EXCEPTION 'FAIL refused for another reason: %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS an authenticated update of merged_into_id is refused';
  END;
  BEGIN
    INSERT INTO public.people (id, first_name, last_name, merged_into_id)
    VALUES ('00000000-0000-0000-0000-000002883014', 'New', 'Person', '00000000-0000-0000-0000-000002883011');
    RAISE EXCEPTION 'FAIL an authenticated caller inserted a person with merged_into_id';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'merged_into_id can only be changed%' THEN
      RAISE EXCEPTION 'FAIL refused for another reason: %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS an authenticated insert with merged_into_id is refused';
  END;
END;
$$;
RESET ROLE;

-- 3b. A signed-in exhibitor reads nothing and writes nothing.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002883103', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM public.person_merges) <> 0
     OR (SELECT count(*) FROM public.person_merge_moves) <> 0 THEN
    RAISE EXCEPTION 'FAIL a non-admin reads the merge audit';
  END IF;
  BEGIN
    INSERT INTO public.person_merges (kept_person_id, merged_person_id, merged_by_person_id, reason)
    VALUES ('00000000-0000-0000-0000-000002883013', '00000000-0000-0000-0000-000002883012',
            '00000000-0000-0000-0000-000002883013', 'self-merge');
    RAISE EXCEPTION 'FAIL a non-admin inserted a merge row';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RAISE NOTICE 'PASS a non-admin neither reads nor writes the merge audit';
END;
$$;
RESET ROLE;

-- 3c. anon reads nothing (no privilege at all).
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM 1 FROM public.person_merges;
    RAISE EXCEPTION 'FAIL anon read person_merges';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS anon cannot read person_merges';
  END;
END;
$$;
RESET ROLE;

-- 4b. The merge functions (running as the table owner) can set merged_into_id.
UPDATE public.people
   SET merged_into_id = '00000000-0000-0000-0000-000002883011'
 WHERE id = '00000000-0000-0000-0000-000002883012';
DO $$
BEGIN
  BEGIN
    UPDATE public.people
       SET merged_into_id = id
     WHERE id = '00000000-0000-0000-0000-000002883011';
    RAISE EXCEPTION 'FAIL a record was merged into itself';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS a record cannot be merged into itself';
  END;
END;
$$;

-- ============================================================================
-- 5. The helper is not callable from the API.
-- ============================================================================
DO $$
BEGIN
  IF has_function_privilege('anon', 'private.person_merge_unmapped_columns()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.person_merge_unmapped_columns()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL person_merge_unmapped_columns is executable by an API role';
  END IF;
  RAISE NOTICE 'PASS person_merge_unmapped_columns is not executable by anon or authenticated';
END;
$$;

ROLLBACK;
