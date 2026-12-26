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
-- of a table is inside the margin.
--
-- ORDER OF AGES. The entry-results view dates an entry by the newest of the entry,
-- the rows it joins (show, trial, class, dog, the tied people and their profiles),
-- the privacy epoch and the caller's last role change. Seeded parents are aged 30
-- days. Child rows are aged from 5 minutes back, so they are newer than any of the
-- inputs this file does not own, and each entry keeps its own distinct time. If one
-- of those inputs is newer than the newest child, the file FAILS (see the end): every
-- entry it feeds would share that time and be read again on every pass.
--
-- SCOPE. Only rows under the ids the two seeds mint (dededede-, dec1a55e-,
-- a1090000-), stamped in the last two days: the reseed writes now(), or midnight of
-- the current date for a few rows. The restore (seed-demo.sql alone) rewrites or
-- removes these rows. Account rows (people, profiles) are never written: a backdated
-- change could be missed by a device that synced before it. The one account value
-- moved is the role-change time of the staff the reseed just re-granted, which the
-- restore stamps again when it re-grants them.
--
-- TRIGGERS. Every `updated_at` trigger would put now() back, so the updates run
-- with session_replication_role = replica (allowed for `postgres` by Supabase).
-- That also stops the triggers that queue email or touch other rows. It is SET
-- LOCAL: it ends with this transaction.
-- ============================================================================
BEGIN;
SET LOCAL session_replication_role = replica;

CREATE TEMP TABLE load_age_people ON COMMIT DROP AS
SELECT DISTINCT tied.person_id
FROM (
  SELECT d.owner_id AS person_id FROM public.dogs d WHERE d.id::text ~ '^(dededede|a1090000)-'
  UNION ALL
  SELECT d.co_owner_id FROM public.dogs d WHERE d.id::text ~ '^(dededede|a1090000)-'
  UNION ALL
  SELECT e.handler_id FROM public.entries e WHERE e.show_id::text ~ '^(dededede|a1090000)-'
) AS tied
WHERE tied.person_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Parents: 30 days old, two minutes apart within each table.
-- ---------------------------------------------------------------------------
WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.clubs
  WHERE id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.clubs t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.shows
  WHERE id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.shows t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.trials
  WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.trials t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT c.id, now() - interval '30 days' - row_number() OVER (ORDER BY c.id) * interval '2 minutes' AS at
  FROM public.classes c
  JOIN public.trials held ON held.id = c.trial_id
  WHERE held.show_id::text ~ '^(dededede|a1090000)-' AND c.updated_at > now() - interval '2 days'
)
UPDATE public.classes t
SET updated_at = aged.at, results_inputs_updated_at = aged.at
FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '30 days' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.dogs
  WHERE id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.dogs t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

UPDATE public.show_visibility_settings SET updated_at = now() - interval '30 days'
WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days';

UPDATE public.trial_visibility_overrides v SET updated_at = now() - interval '30 days'
FROM public.trials t
WHERE t.id = v.trial_id AND t.show_id::text ~ '^(dededede|a1090000)-'
  AND v.updated_at > now() - interval '2 days';

UPDATE public.class_visibility_overrides v SET updated_at = now() - interval '30 days'
FROM public.classes c
JOIN public.trials t ON t.id = c.trial_id
WHERE c.id = v.class_id AND t.show_id::text ~ '^(dededede|a1090000)-'
  AND v.updated_at > now() - interval '2 days';

-- A role grant moves every entry that account reads (MYK9-1476), and the reseed
-- re-grants the demo and load staff.
UPDATE private.user_access_epoch ep SET changed_at = now() - interval '30 days'
WHERE ep.changed_at > now() - interval '2 days'
  AND EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.auth_user_id = ep.auth_user_id
      AND (ur.club_id::text ~ '^(dededede|a1090000)-' OR ur.show_id::text ~ '^(dededede|a1090000)-')
  );

-- ---------------------------------------------------------------------------
-- Children: from 5 minutes back, two minutes apart within each table.
-- ---------------------------------------------------------------------------
WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.dog_registrations
  WHERE dog_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.dog_registrations t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.entries
  WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.entries t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.armbands
  WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.armbands t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  -- A class-level assignment has no show_id, so scope by any of the three.
  SELECT id, now() - interval '5 minutes' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.judge_assignments
  WHERE (show_id::text ~ '^(dededede|a1090000)-'
         OR trial_id::text ~ '^(dededede|a1090000)-'
         OR class_id::text ~ '^(dededede|dec1a55e|a1090000)-')
    AND updated_at > now() - interval '2 days'
)
UPDATE public.judge_assignments t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT id, now() - interval '5 minutes' - row_number() OVER (ORDER BY id) * interval '2 minutes' AS at
  FROM public.enrollments
  WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '2 days'
)
UPDATE public.enrollments t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

WITH aged AS (
  SELECT w.id, now() - interval '5 minutes' - row_number() OVER (ORDER BY w.id) * interval '2 minutes' AS at
  FROM public.waitlist_entries w
  JOIN public.classes c ON c.id = w.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE t.show_id::text ~ '^(dededede|a1090000)-' AND w.updated_at > now() - interval '2 days'
)
UPDATE public.waitlist_entries t SET updated_at = aged.at FROM aged WHERE t.id = aged.id;

-- Fail the run here, not after it. The newest child row is 7 minutes old.
DO $$
DECLARE
  v_fresh text;
BEGIN
  SELECT string_agg(source || '=' || rows, ', ') INTO v_fresh
  FROM (
    SELECT source, count(*) AS rows
    FROM (
      SELECT 'clubs' AS source FROM public.clubs
      WHERE id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'shows' FROM public.shows
      WHERE id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'trials' FROM public.trials
      WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'classes' FROM public.classes c JOIN public.trials t ON t.id = c.trial_id
      WHERE t.show_id::text ~ '^(dededede|a1090000)-' AND c.updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'dogs' FROM public.dogs
      WHERE id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'dog_registrations' FROM public.dog_registrations
      WHERE dog_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'entries' FROM public.entries
      WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'armbands' FROM public.armbands
      WHERE show_id::text ~ '^(dededede|a1090000)-' AND updated_at > now() - interval '6 minutes'
      UNION ALL SELECT 'judge_assignments' FROM public.judge_assignments
      WHERE (show_id::text ~ '^(dededede|a1090000)-'
             OR trial_id::text ~ '^(dededede|a1090000)-'
             OR class_id::text ~ '^(dededede|dec1a55e|a1090000)-')
        AND updated_at > now() - interval '6 minutes'
    ) AS fresh
    GROUP BY source
  ) AS counted;
  IF v_fresh IS NOT NULL THEN
    RAISE EXCEPTION 'MYK9-3608 seeded rows are still fresh: %', v_fresh;
  END IF;

  -- The view's inputs that are not seeded rows. Any one of them newer than the
  -- newest child makes its entries come back whole on every read.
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
    WHERE EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.auth_user_id = ep.auth_user_id
        AND (ur.club_id::text ~ '^(dededede|a1090000)-' OR ur.show_id::text ~ '^(dededede|a1090000)-')
    )
    OR EXISTS (
      SELECT 1 FROM public.people p JOIN load_age_people tied ON tied.person_id = p.id
      WHERE p.auth_user_id = ep.auth_user_id
    )
  ) AS inputs
  WHERE at > now() - interval '7 minutes';
  IF v_fresh IS NOT NULL THEN
    RAISE EXCEPTION 'MYK9-3608 changed in the last 7 minutes, so entry reads would return whole shows: %. Run again later.', v_fresh;
  END IF;
END $$;

COMMIT;
