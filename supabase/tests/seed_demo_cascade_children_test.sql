-- MYK9-2793: the children of every parent supabase/seed-demo.sql resets IN PLACE
-- must be exactly the children the seed handles.
--
-- Why: the seed used to delete-and-recreate public.clubs and public.dogs, and the
-- ON DELETE CASCADE cleared every child row for free. Both are now upserted
-- (shows.club_id is RESTRICT; deleting a dog cascaded away real entries), so the
-- cascade no longer fires and the seed replicates it by hand, table by table.
-- A new CASCADE foreign key to either parent is a table nobody replicated: the seed
-- still runs and still reports success while undeclared rows in that table survive
-- every reseed (docs/lessons/README.md#cascade-delete-vs-upsert). The first run of
-- this test found club_committee_members and club_membership_requests unhandled.
--
-- The declared list below is read straight from pg_constraint (contype = 'f',
-- confrelid = parent, confdeltype = 'c') and compared both ways: a live cascade
-- child missing from the list fails and is named, and a declared child that is no
-- longer a cascade child fails too, so the list cannot rot. There are NO
-- exemptions, including children whose declared rows the seed upserts
-- (club_stripe_accounts was exempted once and was the bug).
--
-- That every declared child really has a live DELETE in the seed is pinned in
-- apps/myk9show/src/test/database/seedDemoCascadeChildrenContract.test.ts, which
-- reads the marker block below. Keep one (parent, child, fk column, scope) row per line.
--
-- scope is NULL for a full clear: the seed's DELETE is exactly
-- `<fk column> IN (<the parent's seeded ids>)` with no other predicate. A text scope
-- names a DELIBERATELY partial clear and says why (public.entries: MYK9-126, only
-- the fixture shows; a real entry on another show must survive). Never use a scope
-- for a child whose declared rows the seed upserts (AC3: club_stripe_accounts was
-- exempted that way and was the bug); the contract test cannot tell, so reviewers must.
--
-- Parents the seed DELETEs (shows, trials and classes it recreates) get the
-- cascade for free and are out of scope. Do not add a parent here until the seed
-- handles all of its children.

BEGIN;

DO $$
DECLARE
  v_missing text;
  v_stale text;
BEGIN
  CREATE TEMP TABLE declared (parent text, child text, fk_column text, scope text) ON COMMIT DROP;
  INSERT INTO declared (parent, child, fk_column, scope) VALUES
-- BEGIN DECLARED CASCADE CHILDREN
  ('public.clubs', 'public.club_committee_members', 'club_id', NULL),
  ('public.clubs', 'public.club_members', 'club_id', NULL),
  ('public.clubs', 'public.club_membership_requests', 'club_id', NULL),
  ('public.clubs', 'public.club_officers', 'club_id', NULL),
  ('public.clubs', 'public.club_premium_templates', 'club_id', NULL),
  ('public.clubs', 'public.club_registry_numbers', 'club_id', NULL),
  ('public.clubs', 'public.club_stripe_accounts', 'club_id', NULL),
  ('public.clubs', 'public.premium_generations', 'club_id', NULL),
  ('public.clubs', 'public.premium_import_attempts', 'club_id', NULL),
  ('public.clubs', 'public.secretary_tasks', 'club_id', NULL),
  ('public.clubs', 'public.user_roles', 'club_id', NULL),
  ('public.dogs', 'public.achievements', 'dog_id', NULL),
  ('public.dogs', 'public.allergies', 'dog_id', NULL),
  ('public.dogs', 'public.dog_registrations', 'dog_id', NULL),
  ('public.dogs', 'public.entries', 'dog_id', 'MYK9-126: only the fixture shows; real entries on other shows survive'),
  ('public.dogs', 'public.genetic_screenings', 'dog_id', NULL),
  ('public.dogs', 'public.health_records', 'dog_id', NULL),
  ('public.dogs', 'public.manual_results', 'dog_id', NULL),
  ('public.dogs', 'public.medications', 'dog_id', NULL),
  ('public.dogs', 'public.ofa_screenings', 'dog_id', NULL),
  ('public.dogs', 'public.pedigree_ancestors', 'dog_id', NULL),
  ('public.dogs', 'public.training_goals', 'dog_id', NULL),
  ('public.dogs', 'public.training_journal_entries', 'dog_id', NULL),
  ('public.dogs', 'public.training_milestones', 'dog_id', NULL),
  ('public.dogs', 'public.vaccinations', 'dog_id', NULL),
  ('public.dogs', 'public.vet_visits', 'dog_id', NULL)
-- END DECLARED CASCADE CHILDREN
  ;

  CREATE TEMP TABLE live (parent text, child text, fk_column text) ON COMMIT DROP;
  -- fk_column is the FK's columns in conkey order, comma separated, so a second
  -- cascading FK from the same child on another column is a row of its own.
  -- conparentid = 0 skips the per-partition clones of a partitioned table's FK.
  INSERT INTO live (parent, child, fk_column)
  SELECT pn.nspname || '.' || p.relname,
         cn.nspname || '.' || c.relname,
         (SELECT string_agg(a.attname, ',' ORDER BY u.ord)
            FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum)
  FROM pg_constraint k
  JOIN pg_class p ON p.oid = k.confrelid
  JOIN pg_namespace pn ON pn.oid = p.relnamespace
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace cn ON cn.oid = c.relnamespace
  WHERE k.contype = 'f'
    AND k.confdeltype = 'c'
    AND k.conparentid = 0
    AND pn.nspname || '.' || p.relname IN (SELECT DISTINCT parent FROM declared);

  SELECT string_agg(l.parent || ' -> ' || l.child || ' (' || coalesce(l.fk_column, '?') || ')', ', ' ORDER BY l.parent, l.child)
    INTO v_missing
  FROM live l
  WHERE NOT EXISTS (SELECT 1 FROM declared d WHERE d.parent = l.parent AND d.child = l.child AND d.fk_column = l.fk_column);

  SELECT string_agg(d.parent || ' -> ' || d.child || ' (' || d.fk_column || ')', ', ' ORDER BY d.parent, d.child)
    INTO v_stale
  FROM declared d
  WHERE NOT EXISTS (SELECT 1 FROM live l WHERE l.parent = d.parent AND l.child = d.child AND l.fk_column = d.fk_column);

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL seed_demo_cascade_children: ON DELETE CASCADE children not handled by supabase/seed-demo.sql or declared here: %', v_missing;
  END IF;
  IF v_stale IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL seed_demo_cascade_children: declared children (parent, child, fk column) that are no longer an ON DELETE CASCADE foreign key: %', v_stale;
  END IF;

  RAISE NOTICE 'PASS seed_demo_cascade_children: % declared children match pg_constraint', (SELECT count(*) FROM declared);
END $$;

ROLLBACK;
