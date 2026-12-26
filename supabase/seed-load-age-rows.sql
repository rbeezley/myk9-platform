-- ============================================================================
-- MYK9-3608: give the rows the load rehearsal just seeded a past `updated_at`.
--
-- Applied by the load-rehearsal workflow ONLY, after seed-load-demo-show-day.sql.
--
-- WHY. A reseed stamps every row with the same fresh time. The app re-reads rows
-- changed since its newest row, less a 30 to 60 second margin, so every seeded row
-- sat inside that margin and each "only what changed" read returned whole tables
-- (517 entries, 264 dogs, 792 registrations) on every pass. A real show does not
-- look like that. Here rows are spread two minutes apart, so only the newest row
-- is inside the margin.
--
-- SCOPE. Only rehearsal rows: rows the restore (seed-demo.sql alone) rewrites or
-- removes. They are named once, below: the demo and load shows, the demo and load
-- clubs and dogs, and what hangs off them. The club demo and show-day fixtures
-- (dededede-0000-0000-0836-/0731-) outlive a reseed, so nothing here touches them.
-- Account rows (people, profiles) are never written. The one account value moved is
-- the role-change time of the @myk9t.com test staff holding a grant on these clubs or
-- shows: the restore re-grants them, which stamps it again.
--
-- ORDER OF AGES. The entry-results view dates an entry by the newest of the entry,
-- the rows it joins (show, trial, class, dog, the tied people and their profiles),
-- the privacy epoch and the reader's last role change or expiry. Seeded parents are
-- aged 30 days. Child rows are aged from 5 minutes back IN EACH SHOW, so every show's
-- newest entry is newer than any input this file does not own. If one of those inputs
-- is newer still, the file FAILS: every entry it feeds would share that time and be
-- read again on every pass.
--
-- TRIGGERS. Every `updated_at` trigger would put now() back, so the updates run
-- with session_replication_role = replica (allowed for `postgres` by Supabase).
-- That also stops the triggers that queue email or touch other rows. It is SET
-- LOCAL: it ends with this transaction.
-- ============================================================================
BEGIN;
SET LOCAL session_replication_role = replica;

-- ---------------------------------------------------------------------------
-- The rehearsal rows.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE load_age_shows ON COMMIT DROP AS
SELECT id FROM public.shows
WHERE id::text ~ '^(dededede-0000-0000-0000-|a1090000-)';

CREATE TEMP TABLE load_age_clubs ON COMMIT DROP AS
SELECT id FROM public.clubs
WHERE id::text ~ '^(dededede-0000-0000-0000-|a1090000-)';

CREATE TEMP TABLE load_age_dogs ON COMMIT DROP AS
SELECT id FROM public.dogs
WHERE id::text ~ '^(dededede-0000-0000-0000-|a1090000-)';

CREATE TEMP TABLE load_age_classes ON COMMIT DROP AS
  SELECT c.id, c.trial_id FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE t.show_id IN (SELECT id FROM load_age_shows);

CREATE TEMP TABLE load_age_people ON COMMIT DROP AS
SELECT DISTINCT tied.person_id
FROM (
  SELECT d.owner_id AS person_id FROM public.dogs d WHERE d.id IN (SELECT id FROM load_age_dogs)
  UNION ALL
  SELECT d.co_owner_id FROM public.dogs d WHERE d.id IN (SELECT id FROM load_age_dogs)
  UNION ALL
  SELECT e.handler_id FROM public.entries e WHERE e.show_id IN (SELECT id FROM load_age_shows)
) AS tied
WHERE tied.person_id IS NOT NULL;

CREATE TEMP TABLE load_age_accounts ON COMMIT DROP AS
SELECT DISTINCT ur.auth_user_id
FROM public.user_roles ur
JOIN public.people p ON p.auth_user_id = ur.auth_user_id
WHERE p.email LIKE '%@myk9t.com'
  AND (ur.club_id IN (SELECT id FROM load_age_clubs)
       OR ur.show_id IN (SELECT id FROM load_age_shows));

-- ---------------------------------------------------------------------------
-- Parents: 30 days old, two minutes apart within each table.
-- ---------------------------------------------------------------------------
WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.clubs
  WHERE id IN (SELECT id FROM load_age_clubs)
)
UPDATE public.clubs t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.shows
  WHERE id IN (SELECT id FROM load_age_shows)
)
UPDATE public.shows t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.trials
  WHERE show_id IN (SELECT id FROM load_age_shows)
)
UPDATE public.trials t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.classes
  WHERE id IN (SELECT id FROM load_age_classes)
)
UPDATE public.classes t SET updated_at = aged.at, results_inputs_updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.dogs
  WHERE id IN (SELECT id FROM load_age_dogs)
)
UPDATE public.dogs t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

UPDATE public.show_visibility_settings SET updated_at = now() - interval '30 days'
WHERE show_id IN (SELECT id FROM load_age_shows);

UPDATE public.trial_visibility_overrides SET updated_at = now() - interval '30 days'
WHERE trial_id IN (SELECT id FROM public.trials WHERE show_id IN (SELECT id FROM load_age_shows));

UPDATE public.class_visibility_overrides SET updated_at = now() - interval '30 days'
WHERE class_id IN (SELECT id FROM load_age_classes);

-- A role grant moves every entry that account reads (MYK9-1476).
UPDATE private.user_access_epoch SET changed_at = now() - interval '30 days'
WHERE auth_user_id IN (SELECT auth_user_id FROM load_age_accounts);

-- ---------------------------------------------------------------------------
-- Children: from 5 minutes back, two minutes apart within each show.
-- ---------------------------------------------------------------------------
WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (PARTITION BY true ORDER BY id) * interval '2 minutes' AS at
  FROM public.dog_registrations
  WHERE dog_id IN (SELECT id FROM load_age_dogs)
)
UPDATE public.dog_registrations t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (PARTITION BY show_id ORDER BY id) * interval '2 minutes' AS at
  FROM public.entries
  WHERE show_id IN (SELECT id FROM load_age_shows)
)
UPDATE public.entries t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (PARTITION BY show_id ORDER BY id) * interval '2 minutes' AS at
  FROM public.armbands
  WHERE show_id IN (SELECT id FROM load_age_shows)
)
UPDATE public.armbands t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

-- A class-level assignment has no show_id, so it is scoped by class as well.
WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (PARTITION BY show_id ORDER BY id) * interval '2 minutes' AS at
  FROM public.judge_assignments
  WHERE show_id IN (SELECT id FROM load_age_shows)
     OR class_id IN (SELECT id FROM load_age_classes)
)
UPDATE public.judge_assignments t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (PARTITION BY show_id ORDER BY id) * interval '2 minutes' AS at
  FROM public.enrollments
  WHERE show_id IN (SELECT id FROM load_age_shows)
)
UPDATE public.enrollments t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (PARTITION BY true ORDER BY id) * interval '2 minutes' AS at
  FROM public.waitlist_entries
  WHERE class_id IN (SELECT id FROM load_age_classes)
)
UPDATE public.waitlist_entries t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

-- Fail the run here, not after it. The newest child row is 7 minutes old.
DO $$
DECLARE
  v_fresh text;
BEGIN
  SELECT string_agg(source || '=' || rows, ', ') INTO v_fresh
  FROM (
    SELECT 'clubs' AS source, count(*) AS rows FROM public.clubs
    WHERE (id IN (SELECT id FROM load_age_clubs)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'shows' AS source, count(*) AS rows FROM public.shows
    WHERE (id IN (SELECT id FROM load_age_shows)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'trials' AS source, count(*) AS rows FROM public.trials
    WHERE (show_id IN (SELECT id FROM load_age_shows)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'classes' AS source, count(*) AS rows FROM public.classes
    WHERE (id IN (SELECT id FROM load_age_classes)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'dogs' AS source, count(*) AS rows FROM public.dogs
    WHERE (id IN (SELECT id FROM load_age_dogs)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'dog_registrations' AS source, count(*) AS rows FROM public.dog_registrations
    WHERE (dog_id IN (SELECT id FROM load_age_dogs)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'entries' AS source, count(*) AS rows FROM public.entries
    WHERE (show_id IN (SELECT id FROM load_age_shows)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'armbands' AS source, count(*) AS rows FROM public.armbands
    WHERE (show_id IN (SELECT id FROM load_age_shows)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'judge_assignments' AS source, count(*) AS rows FROM public.judge_assignments
    WHERE (show_id IN (SELECT id FROM load_age_shows)
     OR class_id IN (SELECT id FROM load_age_classes)) AND updated_at > now() - interval '6 minutes'
    UNION ALL
    SELECT 'waitlist_entries' AS source, count(*) AS rows FROM public.waitlist_entries
    WHERE (class_id IN (SELECT id FROM load_age_classes)) AND updated_at > now() - interval '6 minutes'
  ) AS counted
  WHERE rows > 0;
  IF v_fresh IS NOT NULL THEN
    RAISE EXCEPTION 'MYK9-3608 seeded rows are still fresh: %', v_fresh;
  END IF;

  -- The view's inputs that are not rehearsal rows.
  SELECT string_agg(source || ' at ' || at::text, ', ') INTO v_fresh
  FROM (
    SELECT 'the results privacy epoch' AS source, max(updated_at) AS at
    FROM private.results_privacy_epoch
    UNION ALL
    SELECT 'a tied person', max(p.updated_at)
    FROM public.people p JOIN load_age_people tied ON tied.person_id = p.id
    UNION ALL
    SELECT 'a tied profile', max(ep.updated_at)
    FROM public.exhibitor_profiles ep
    JOIN public.people p ON p.auth_user_id = ep.auth_user_id
    JOIN load_age_people tied ON tied.person_id = p.id
    UNION ALL
    SELECT 'a role change', max(ep.changed_at)
    FROM private.user_access_epoch ep
    WHERE ep.auth_user_id IN (SELECT auth_user_id FROM load_age_accounts)
       OR ep.auth_user_id IN (
         SELECT p.auth_user_id FROM public.people p JOIN load_age_people tied ON tied.person_id = p.id)
    UNION ALL
    SELECT 'a role expiry', max(ur.expires_at)
    FROM public.user_roles ur
    WHERE ur.expires_at <= now()
      AND (ur.auth_user_id IN (SELECT auth_user_id FROM load_age_accounts)
           OR ur.auth_user_id IN (
             SELECT p.auth_user_id FROM public.people p JOIN load_age_people tied ON tied.person_id = p.id))
  ) AS inputs
  WHERE at > now() - interval '7 minutes';
  IF v_fresh IS NOT NULL THEN
    RAISE EXCEPTION 'MYK9-3608 changed in the last 7 minutes, so entry reads would return whole shows: %. Run again later.', v_fresh;
  END IF;
END $$;

COMMIT;
