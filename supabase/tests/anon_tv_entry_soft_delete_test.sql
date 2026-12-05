-- MYK9-149 / SA-2026-07-29-08 behavioral contract.
-- A soft-deleted entry in an otherwise public show must be absent from every
-- public entry surface, while a live entry in that same show remains visible.
-- All fixtures roll back.

BEGIN;

SET LOCAL ROLE service_role;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000149001', 'MYK9-149 TV Club');

INSERT INTO public.shows (
  id, name, organization, start_date, end_date, club_id, status
)
VALUES (
  '00000000-0000-0000-0000-000000149002',
  'MYK9-149 TV Show',
  'AKC',
  current_date,
  current_date + 1,
  '00000000-0000-0000-0000-000000149001',
  'published'
);

INSERT INTO public.trials (id, show_id, name, date)
VALUES (
  '00000000-0000-0000-0000-000000149003',
  '00000000-0000-0000-0000-000000149002',
  'MYK9-149 Trial',
  current_date
);

INSERT INTO public.classes (id, trial_id, name, status)
VALUES (
  '00000000-0000-0000-0000-000000149004',
  '00000000-0000-0000-0000-000000149003',
  'Container Novice',
  'in_progress'
);

UPDATE public.classes
SET results_released_at = now()
WHERE id = '00000000-0000-0000-0000-000000149004';

INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000000149005', 'TV', 'Handler', 'myk9149-tv@example.test');

-- MYK9-969: results are private by default, and a private entry reaches anon
-- anonymised under a fresh id. This file is about tombstones, not privacy, so
-- the one person tied to these entries gets an account (handle_new_user adopts
-- the people row by email and creates the profile) and opts in.
RESET ROLE;
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
) VALUES ('00000000-0000-0000-0000-000000149105', '00000000-0000-0000-0000-000000000000',
          'authenticated', 'authenticated', 'myk9149-tv@example.test', '', now(), now(), now(),
          '{}', '{}', false, false, false);
UPDATE public.exhibitor_profiles SET results_public = true
WHERE auth_user_id = '00000000-0000-0000-0000-000000149105';
SET LOCAL ROLE service_role;

-- Two dogs, because entries_dog_class_unique_idx is UNIQUE (dog_id, class_id)
-- over live, non-withdrawn/scratched rows, so two 'confirmed' entries for one
-- dog in one class collide on INSERT, before the soft-delete below ever runs.
-- (MYK9-639 added `deleted_at IS NULL` to that predicate, so a tombstone no
-- longer reserves the seat. The collision here is between two LIVE rows, so it
-- still happens and this fixture still needs two dogs.)
INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES
  (
    '00000000-0000-0000-0000-000000149006',
    'TV Dog',
    'TV',
    'Beagle',
    '00000000-0000-0000-0000-000000149005'
  ),
  (
    '00000000-0000-0000-0000-000000149009',
    'TV Dog Two',
    'TV2',
    'Beagle',
    '00000000-0000-0000-0000-000000149005'
  );

-- `trg_entries_require_dog_registration` (20260828210000) refuses an entry whose dog
-- holds no registration for the trial's registry. These fixtures predate that rule
-- and are about something else entirely, so give every dog an AKC number -- every
-- trial in this file is AKC -- rather than reshaping the test around it.
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC (American Kennel Club)', 'SR' || upper(substr(md5(d.id::text), 1, 8)), true
FROM public.dogs d
WHERE NOT EXISTS (
  SELECT 1 FROM public.dog_registrations r WHERE r.dog_id = d.id
);

INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband,
  is_in_ring, is_scored
)
VALUES
  (
    '00000000-0000-0000-0000-000000149007',
    '00000000-0000-0000-0000-000000149006',
    '00000000-0000-0000-0000-000000149004',
    '00000000-0000-0000-0000-000000149002',
    '00000000-0000-0000-0000-000000149003',
    '00000000-0000-0000-0000-000000149005',
    'confirmed',
    '149-live',
    false,
    false
  ),
  (
    '00000000-0000-0000-0000-000000149008',
    '00000000-0000-0000-0000-000000149009',
    '00000000-0000-0000-0000-000000149004',
    '00000000-0000-0000-0000-000000149002',
    '00000000-0000-0000-0000-000000149003',
    '00000000-0000-0000-0000-000000149005',
    'confirmed',
    '149-deleted',
    false,
    false
  );

UPDATE public.entries
SET deleted_at = now()
WHERE id = '00000000-0000-0000-0000-000000149008';

DO $$
DECLARE
  policy_qual text;
BEGIN
  SELECT policy.qual
  INTO policy_qual
  FROM pg_policies AS policy
  WHERE policy.schemaname = 'public'
    AND policy.tablename = 'entries'
    AND policy.policyname = 'entries_anon_select_for_tv';

  IF policy_qual IS NULL OR NOT EXISTS (
    SELECT 1
    FROM pg_policies AS policy
    WHERE policy.schemaname = 'public'
      AND policy.tablename = 'entries'
      AND policy.policyname = 'entries_anon_select_for_tv'
      AND policy.cmd = 'SELECT'
      AND 'anon' = ANY(policy.roles)
      AND regexp_count(lower(policy.qual), 'deleted_at') >= 2
      AND lower(policy.qual) LIKE '%status%'
  ) THEN
    RAISE EXCEPTION
      'FAIL applied anon TV policy does not include both entry and show soft-delete predicates: %',
      policy_qual;
  END IF;
END;
$$;

DO $$
DECLARE
  hidden_count bigint;
BEGIN
  UPDATE public.classes
  SET deleted_at = now()
  WHERE id = '00000000-0000-0000-0000-000000149004';

  SELECT count(*)
  INTO hidden_count
  FROM public.tv_class_entry_counts(
    '00000000-0000-0000-0000-000000149002',
    ARRAY['00000000-0000-0000-0000-000000149004']::uuid[]
  );

  IF hidden_count IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL public count returned a hidden class: % rows', hidden_count;
  END IF;

  UPDATE public.classes
  SET deleted_at = NULL
  WHERE id = '00000000-0000-0000-0000-000000149004';

  UPDATE public.entries
  SET entry_status = 'moved'
  WHERE id = '00000000-0000-0000-0000-000000149007';

  SELECT counts.entry_count
  INTO hidden_count
  FROM public.tv_class_entry_counts(
    '00000000-0000-0000-0000-000000149002',
    ARRAY['00000000-0000-0000-0000-000000149004']::uuid[]
  ) AS counts;

  IF hidden_count IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL public count included a moved entry: % rows', hidden_count;
  END IF;

  UPDATE public.entries
  SET entry_status = 'confirmed'
  WHERE id = '00000000-0000-0000-0000-000000149007';
END;
$$;

UPDATE public.classes
SET results_released_at = NULL
WHERE id = '00000000-0000-0000-0000-000000149004';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.view_public_entry_results
    WHERE class_id = '00000000-0000-0000-0000-000000149004'
  ) THEN
    RAISE EXCEPTION 'FAIL unreleased class entries remain enumerable in public results view';
  END IF;
END;
$$;

UPDATE public.classes
SET results_released_at = now()
WHERE id = '00000000-0000-0000-0000-000000149004';

SET LOCAL ROLE anon;

DO $$
DECLARE
  live_entry_id uuid := '00000000-0000-0000-0000-000000149007';
  v_show_id uuid := '00000000-0000-0000-0000-000000149002';
  v_class_id uuid := '00000000-0000-0000-0000-000000149004';
  tv_ids uuid[];
  public_view_ids uuid[];
  tv_entry_count bigint;
  protected_value text;
  protected_column text;
BEGIN
  -- Anonymous callers must use the dedicated TV RPC/view surfaces rather than
  -- enumerating base entry identifiers, even for a public show.
  BEGIN
    PERFORM 1 FROM public.entries AS e WHERE e.class_id = v_class_id;
    RAISE EXCEPTION 'FAIL anon can read base entries';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  -- The TV running order and canonical total are SECURITY DEFINER RPCs, so
  -- assert the public runtime path independently of the base-table policy.
  SELECT array_agg(board.id ORDER BY board.id)
  INTO tv_ids
  FROM public.tv_board_entries(v_show_id, ARRAY[v_class_id]::uuid[]) AS board;

  IF tv_ids IS DISTINCT FROM ARRAY[live_entry_id] THEN
    RAISE EXCEPTION
      'FAIL TV board returned %, expected only the live entry', tv_ids;
  END IF;

  SELECT counts.entry_count
  INTO tv_entry_count
  FROM public.tv_class_entry_counts(v_show_id, ARRAY[v_class_id]::uuid[]) AS counts
  WHERE counts.class_id = v_class_id;

  IF tv_entry_count IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION
      'FAIL TV count returned %, expected one live entry', tv_entry_count;
  END IF;

  -- Public results are served through the release-gated view rather than the
  -- base table. It must apply its own row predicate because owner-run views do
  -- not inherit the caller's RLS policy.
  SELECT array_agg(results.id ORDER BY results.id)
  INTO public_view_ids
  FROM public.view_public_entry_results AS results
  WHERE results.show_id = v_show_id;

  IF public_view_ids IS DISTINCT FROM ARRAY[live_entry_id] THEN
    RAISE EXCEPTION
      'FAIL public results view returned %, expected only the live entry', public_view_ids;
  END IF;

  -- Keep the column-level anon boundary intact while exercising the same
  -- public role as the TV and public-results checks above. The base table
  -- grants only expose id/class_id; operational and PII columns remain denied.
  FOREACH protected_column IN ARRAY ARRAY[
    'payment_status',
    'entry_fee',
    'total_score',
    'final_placement',
    'judge_notes'
  ] LOOP
    protected_value := NULL;
    BEGIN
      EXECUTE format(
        'SELECT %I::text FROM public.entries WHERE id = $1',
        protected_column
      ) INTO protected_value USING live_entry_id;
      RAISE EXCEPTION
        'FAIL anon can read protected entries column %', protected_column;
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;
  END LOOP;

  RAISE NOTICE
    'PASS anon REST, TV, public-view, protected-column, and unreleased-row boundaries hold';
END;
$$;

-- ===========================================================================
-- MYK9-404 / SA-2026-09-05-07: the same tombstone rule, one and two levels up.
--
-- view_public_entry_results guarded the ENTRY and the SHOW but not the CLASS or
-- the TRIAL between them, so soft-deleting a class left its entries publicly
-- readable with their released results. The view is security_invoker = false and
-- owned by a BYPASSRLS role, so its WHERE clause is the only guard — no policy
-- was ever going to catch this.
--
-- Each level is asserted against a POSITIVE CONTROL on the same row: the live
-- entry must be visible first, then vanish when its parent is tombstoned, then
-- come back when the tombstone is lifted. An absence assertion on its own
-- cannot tell "correctly filtered" from "never visible in the first place".
-- ===========================================================================

RESET ROLE;
SET LOCAL ROLE service_role;

DO $$
DECLARE
  live_entry CONSTANT uuid := '00000000-0000-0000-0000-000000149007';
  the_class  CONSTANT uuid := '00000000-0000-0000-0000-000000149004';
  the_trial  CONSTANT uuid := '00000000-0000-0000-0000-000000149003';
  visible boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.view_public_entry_results WHERE id = live_entry)
    INTO visible;
  IF NOT visible THEN
    RAISE EXCEPTION 'FAIL positive control: the live entry is not publicly visible to begin with';
  END IF;

  UPDATE public.classes SET deleted_at = now() WHERE id = the_class;
  SELECT EXISTS (SELECT 1 FROM public.view_public_entry_results WHERE id = live_entry)
    INTO visible;
  IF visible THEN
    RAISE EXCEPTION 'FAIL an entry of a soft-deleted CLASS is still publicly readable';
  END IF;

  UPDATE public.classes SET deleted_at = NULL WHERE id = the_class;
  SELECT EXISTS (SELECT 1 FROM public.view_public_entry_results WHERE id = live_entry)
    INTO visible;
  IF NOT visible THEN
    RAISE EXCEPTION 'FAIL restoring the class did not restore the entry — the predicate is not the class tombstone';
  END IF;

  UPDATE public.trials SET deleted_at = now() WHERE id = the_trial;
  SELECT EXISTS (SELECT 1 FROM public.view_public_entry_results WHERE id = live_entry)
    INTO visible;
  IF visible THEN
    RAISE EXCEPTION 'FAIL an entry of a soft-deleted TRIAL is still publicly readable';
  END IF;

  UPDATE public.trials SET deleted_at = NULL WHERE id = the_trial;
  SELECT EXISTS (SELECT 1 FROM public.view_public_entry_results WHERE id = live_entry)
    INTO visible;
  IF NOT visible THEN
    RAISE EXCEPTION 'FAIL restoring the trial did not restore the entry';
  END IF;

  RAISE NOTICE 'PASS the public results view follows class and trial tombstones, both directions';
END;
$$;

-- MYK9-2777 (folded into MYK9-2631): the TV board RPC follows the same class and
-- trial tombstones. It is SECURITY DEFINER, so its WHERE clause is the only
-- guard; read it as anon, the public board's caller, against the same positive
-- control in both directions.
DO $$
DECLARE
  live_entry CONSTANT uuid := '00000000-0000-0000-0000-000000149007';
  the_show   CONSTANT uuid := '00000000-0000-0000-0000-000000149002';
  the_class  CONSTANT uuid := '00000000-0000-0000-0000-000000149004';
  the_trial  CONSTANT uuid := '00000000-0000-0000-0000-000000149003';
  step text;
  on_board boolean;
BEGIN
  FOREACH step IN ARRAY ARRAY[
    'live', 'class deleted', 'class restored', 'trial deleted', 'trial restored'
  ] LOOP
    IF step = 'class deleted' THEN
      UPDATE public.classes SET deleted_at = now() WHERE id = the_class;
    ELSIF step = 'class restored' THEN
      UPDATE public.classes SET deleted_at = NULL WHERE id = the_class;
    ELSIF step = 'trial deleted' THEN
      UPDATE public.trials SET deleted_at = now() WHERE id = the_trial;
    ELSIF step = 'trial restored' THEN
      UPDATE public.trials SET deleted_at = NULL WHERE id = the_trial;
    END IF;

    PERFORM set_config('role', 'anon', true);
    SELECT EXISTS (
      SELECT 1 FROM public.tv_board_entries(the_show, ARRAY[the_class]::uuid[]) AS board
       WHERE board.id = live_entry
    ) INTO on_board;
    PERFORM set_config('role', 'service_role', true);

    IF on_board IS DISTINCT FROM (step NOT IN ('class deleted', 'trial deleted')) THEN
      RAISE EXCEPTION 'FAIL TV board after "%": live entry on board = %', step, on_board;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS the TV board follows class and trial tombstones, both directions';
END;
$$;

-- The guard above is only the guard while the view stays owner-run. A bare
-- CREATE OR REPLACE VIEW wipes reloptions and security_invoker silently reverts
-- to its default — which is the value this view wants, so the mistake would look
-- harmless here and did not elsewhere (20260817170000's sibling handed every
-- authenticated user judge_notes and payment_status that way). Assert the
-- metadata, folding a NULL reloptions to false rather than skipping it.
DO $$
DECLARE
  invoker text;
BEGIN
  SELECT coalesce(
           (SELECT option_value
              FROM pg_options_to_table(c.reloptions)
             WHERE option_name = 'security_invoker'),
           'false')
    INTO invoker
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'view_public_entry_results';

  IF invoker IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION
      'FAIL view_public_entry_results is no longer owner-run (security_invoker = %)', invoker;
  END IF;

  RAISE NOTICE 'PASS view_public_entry_results kept security_invoker = false';
END;
$$;

RESET ROLE;
ROLLBACK;
