-- =============================================================================
-- MYK9-3080: class-wide progress ("11 of 24 dogs finished") for exhibitors
-- =============================================================================
-- An exhibitor's phone holds only their own entries, so a class count built from the local
-- replica reads "1 of 1". get_my_entry_queue_places already runs on the exhibitor's poll and
-- already reads every entry of the caller's classes to count a place, so it now also returns,
-- for each of the caller's own entries, its class's two numbers and whether they may be
-- shown as current:
--
--   class_finished     expected entries that are accounted for
--   class_total        entries the show still expects to put in the ring
--   class_claim_state  live | paper | stale (same rule as the place's claim_state, but
--                      judged for the CLASS, so it is also set for a dog already in the ring)
--
-- The accounting is refresh_class_scoring_state's (the class page's own numbers, MYK9-645):
--   expected  = live row, entry_status not in scratched/withdrawn/moved/not_accepted/absent,
--               check_in_status not pulled
--   finished  = expected AND private.entry_is_accounted(is_scored, result_status)
-- A finished run counts the same whatever its result: a qualifying run turned non-qualifying
-- (or the reverse) never changes the number, and no outcome is read or returned.
--
-- Scope and cost: the classes are the ones the caller's OWN entries are in (the same capped
-- list the place uses), one aggregate over those classes' entries, no new read or poll.
-- The caller learns two counts for classes they already compete in, no identity.
--
-- The RPC's return type grows, so it is dropped and recreated; the ACL is restated unchanged.
-- An older client reading the new function ignores the extra columns; a newer client against
-- the old function sees them missing and shows no class line.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.class_progress_for_classes(p_class_ids uuid[])
RETURNS TABLE (class_id uuid, finished integer, total integer, claim_state text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.id AS class_id,
         coalesce(n.finished, 0)::integer AS finished,
         coalesce(n.total, 0)::integer AS total,
         -- the claim rule of entry_queue_places_for_classes, judged for the class
         CASE
           WHEN coalesce(c.scores_on_paper, NOT s.uses_device_scoring, false) THEN 'paper'
           WHEN c.status = 'in_progress'
                AND c.ring_phase IS DISTINCT FROM 'break'
                AND c.ring_phase IS DISTINCT FROM 'briefing'
                AND greatest(ra.last_activity_at, c.actual_start_time)
                    < now() - private.ring_claim_stale_after() THEN 'stale'
           ELSE 'live'
         END AS claim_state
    FROM public.classes c
    LEFT JOIN public.trials t ON t.id = c.trial_id
    LEFT JOIN public.shows s ON s.id = t.show_id
    LEFT JOIN private.class_ring_activity ra ON ra.class_id = c.id
    LEFT JOIN LATERAL (
      SELECT count(*) AS total,
             count(*) FILTER (WHERE private.entry_is_accounted(e.is_scored, e.result_status)) AS finished
        FROM public.entries e
       WHERE e.class_id = c.id
         AND e.deleted_at IS NULL
         AND coalesce(e.entry_status, '') NOT IN
             ('scratched', 'withdrawn', 'moved', 'not_accepted', 'absent')
         AND e.check_in_status IS DISTINCT FROM 'pulled'
    ) n ON true
   WHERE c.id = ANY (p_class_ids)
     AND c.deleted_at IS NULL;
$$;

COMMENT ON FUNCTION private.class_progress_for_classes(uuid[]) IS
  'MYK9-3080: internal. Per class: expected entries (total), those accounted for (finished; refresh_class_scoring_state''s rule, any result counts alike) and claim_state (live | paper | stale, as entry_queue_places_for_classes). Counts only. Not callable from the API.';

REVOKE ALL ON FUNCTION private.class_progress_for_classes(uuid[]) FROM PUBLIC, anon, authenticated;

DROP FUNCTION public.get_my_entry_queue_places(uuid[]);

CREATE FUNCTION public.get_my_entry_queue_places(p_entry_ids uuid[])
RETURNS TABLE (
  entry_id uuid,
  place integer,
  claim_state text,
  class_finished integer,
  class_total integer,
  class_claim_state text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH me AS (
    SELECT p.id AS person_id
      FROM public.people p
     WHERE p.auth_user_id = (SELECT auth.uid())
  ),
  -- The caller's own entries among the request, capped so one call cannot
  -- fan out over a whole show's classes.
  mine AS (
    SELECT e.id, e.class_id, e.run_order
      FROM public.entries e
     WHERE e.id = ANY (p_entry_ids[1:200])
       AND e.deleted_at IS NULL
       AND (
         EXISTS (SELECT 1 FROM me WHERE me.person_id = e.handler_id)
         OR EXISTS (
           SELECT 1
             FROM public.dogs d
             JOIN me ON me.person_id = d.owner_id
            WHERE d.id = e.dog_id
         )
       )
  ),
  waiting AS (
    SELECT s.entry_id, s.place, s.claim_state
      FROM public.entry_queue_places_for_classes(
        ARRAY(SELECT DISTINCT m.class_id FROM mine m WHERE m.class_id IS NOT NULL)
      ) s
  ),
  progress AS (
    SELECT cp.class_id, cp.finished, cp.total, cp.claim_state
      FROM private.class_progress_for_classes(
        ARRAY(SELECT DISTINCT m.class_id FROM mine m WHERE m.class_id IS NOT NULL)
      ) cp
  )
  SELECT m.id AS entry_id,
         w.place AS place,
         w.claim_state AS claim_state,
         pr.finished AS class_finished,
         pr.total AS class_total,
         pr.claim_state AS class_claim_state
    FROM mine m
    LEFT JOIN waiting w ON w.entry_id = m.id
    LEFT JOIN progress pr ON pr.class_id = m.class_id;
$$;

COMMENT ON FUNCTION public.get_my_entry_queue_places(uuid[]) IS
  'MYK9-995 / MYK9-1969 / MYK9-3080: for the caller''s own entries (handler or dog owner): 1-based place in the ringside waiting queue and whether it may be shown as live, paper (position only) or stale (place and claim_state are NULL when not waiting or run order unset), plus the entry''s class progress: class_finished of class_total expected entries accounted for (any result counts alike, no outcome) and class_claim_state (live | paper | stale). Counts only.';

REVOKE ALL ON FUNCTION public.get_my_entry_queue_places(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_entry_queue_places(uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.get_my_entry_queue_places(uuid[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_entry_queue_places(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_entry_queue_places(uuid[]) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
