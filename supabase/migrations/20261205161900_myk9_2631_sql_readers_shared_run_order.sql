-- =============================================================================
-- MYK9-2631: the SQL readers that put dogs in line follow the shared
-- run-order rule (Rule 1, Phase 1b of docs/plan-one-rule-one-place.md)
-- =============================================================================
-- supabase/functions/_shared/runOrder.ts (MYK9-2630) is the ONE TypeScript rule
-- for which dogs are in the running line and in what order. SQL cannot import
-- it, so this migration restates it once, in two private helpers, and moves the
-- place in line and the TV board onto them:
--
--   private.run_order_line_state  toRunOrderRow's inLine / inRing verdict
--   private.run_order_armband_key armbandOrderKey
--
--   entry_queue_places_for_classes  now leaves out a held entry (no registration
--       number, MYK9-1162) and sorts a dog with neither run order nor armband
--       LAST (it sorted first and pushed every place back by one), with the
--       armband's label before the id on a tie (12 before 12A).
--   tv_board_entries  now lists only the dogs in line (waiting or in the ring),
--       so Pending, held, finished and excused dogs leave the board; sorts in
--       the shared order; and reports a dog checked in as in the ring as in the
--       ring. A dog scored while still flagged in the ring (check-in completed,
--       the next dog not yet called) stays on the board as the in-ring dog, as
--       before (a display row; it holds no place in line). It also checks
--       the class and trial tombstones, not only the entry's and the show's
--       (MYK9-2777).
--
-- emergency_packet_input is NOT replaced: the packet renderer re-sorts its
-- entries with compareRunOrder itself (emergencyTrialPacket.ts, MYK9-2630), so
-- the SQL order there decides nothing (owner decision, 2026-12-05).
--
-- The order everywhere is compareRunOrder: the run order, the armband in place
-- of a missing or zero one, a dog with neither last; then the armband key, its
-- label (ICU root collation, as JavaScript's localeCompare), then the id.
--
-- A NULL check_in_status reads as `no-status`, as on every TypeScript adapter
-- (MYK9-995 parity fixture row a21; runOrderStatusTable.test.ts). A recorded
-- `withdrawn` RESULT keeps the dog in line, as toRunOrderRow does, pending the
-- owner's decision (MYK9-2770).
--
-- Pinned by supabase/tests/myk9_2631_run_order_sql_readers_test.sql, whose
-- fixture apps/myk9show/src/lib/reports/runOrderSqlReaders.test.ts runs through
-- the TypeScript rule.
--
-- Every replaced function keeps its signature, return type, SECURITY DEFINER,
-- search_path and ACL; the ACLs are restated below. Callers
-- (get_my_entry_queue_places, show_dogs_limited_view, push-trigger-run-proximity,
-- the TV board) need no change.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- The armband's ordering key (runOrder.ts armbandOrderKey): its leading digits,
-- at most 9, or NULL when there are none. `12A` orders as 12. No sign is read.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.run_order_armband_key(p_armband text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT substring(p_armband FROM '^\s*([0-9]{1,9})')::integer;
$$;

COMMENT ON FUNCTION private.run_order_armband_key(text) IS
  'MYK9-2631: an armband''s ordering key, as supabase/functions/_shared/runOrder.ts armbandOrderKey reads it: its leading digits (at most 9), or NULL.';

-- -----------------------------------------------------------------------------
-- Where a dog stands in the running line (runOrder.ts toRunOrderRow):
-- 'waiting', 'in_ring', or NULL when it is not in line (declined or moved,
-- withdrawn, absent, pulled or scratched, Pending, scored or settled by an
-- absent/excused/disqualified result, held, or a check-in the waiting allowlist
-- does not admit). The caller filters soft-deleted rows and passes the server's
-- held verdict (public.entry_awaiting_registration_number).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.run_order_line_state(
  p_entry_status text,
  p_check_in_status text,
  p_result_status text,
  p_is_scored boolean,
  p_is_in_ring boolean,
  p_held boolean
)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  WITH f AS (
    SELECT lower(btrim(coalesce(p_entry_status, ''))) AS lifecycle,
           lower(btrim(coalesce(p_check_in_status, 'no-status'))) AS check_in,
           lower(btrim(coalesce(p_result_status, ''))) AS result
  ),
  s AS (
    SELECT CASE
             -- settled elsewhere or declined: not a dog of this class
             WHEN lifecycle IN ('moved', 'not_accepted', 'rejected') THEN NULL
             -- not running, by precedence (R1-a): withdrawn, absent, pulled
             WHEN lifecycle IN ('withdrawn', 'cancelled') THEN NULL
             WHEN lifecycle = 'absent' OR result = 'absent' THEN NULL
             WHEN lifecycle = 'scratched' OR check_in = 'pulled' THEN NULL
             -- Pending (PENDING_ENTRY_STATUSES): listed, no place in line
             WHEN lifecycle IN ('submitted', 'pending', 'draft', 'no-status',
                                'pending-payment', 'paid', 'promotion-expired') THEN NULL
             -- accounted: scored, or an absent/excused/disqualified result
             WHEN coalesce(p_is_scored, false)
                  OR result IN ('absent', 'excused', 'disqualified') THEN NULL
             -- held for a registration number (MYK9-1162)
             WHEN coalesce(p_held, false) THEN NULL
             -- the queue status: the check-in, else the lifecycle word ('' = none yet)
             ELSE coalesce(nullif(check_in, ''),
                           CASE WHEN lifecycle IN ('accepted', '') THEN '' ELSE lifecycle END)
           END AS status
      FROM f
  )
  SELECT CASE
           WHEN status IS NULL THEN NULL
           -- WAITING_STATUSES, the allowlist; '' (no status yet) is in line
           WHEN status <> '' AND status NOT IN (
             'no-status', 'checked-in', 'at-gate', 'come-to-gate', 'conflict', 'in-ring',
             'draft', 'submitted', 'paid', 'confirmed', 'scheduled', 'pending-payment',
             'promotion-expired', 'move-up-requested', 'competing'
           ) THEN NULL
           WHEN coalesce(p_is_in_ring, false) OR status IN ('in-ring', 'competing') THEN 'in_ring'
           ELSE 'waiting'
         END
    FROM s;
$$;

COMMENT ON FUNCTION private.run_order_line_state(text, text, text, boolean, boolean, boolean) IS
  'MYK9-2631: waiting | in_ring | NULL (not in the running line), as supabase/functions/_shared/runOrder.ts toRunOrderRow decides it. The one SQL statement of that rule; entry_queue_places_for_classes and tv_board_entries read it.';

REVOKE ALL ON FUNCTION private.run_order_armband_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.run_order_line_state(text, text, text, boolean, boolean, boolean)
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Place in line (replaces 20261127183100_myk9_2391_pending_not_in_line.sql)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.entry_queue_places_for_classes(p_class_ids uuid[])
RETURNS TABLE (entry_id uuid, place integer, claim_state text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT w.id AS entry_id,
         w.place,
         CASE
           WHEN cs.on_paper THEN 'paper'
           -- a break or briefing is routine: the place is not moving, the class has not gone quiet
           WHEN cs.status = 'in_progress'
                AND cs.ring_phase IS DISTINCT FROM 'break'
                AND cs.ring_phase IS DISTINCT FROM 'briefing'
                AND cs.last_activity < now() - private.ring_claim_stale_after() THEN 'stale'
           ELSE 'live'
         END AS claim_state
    FROM (
      SELECT e.id,
             e.class_id,
             e.run_order,
             row_number() OVER (
               PARTITION BY e.class_id
               -- the shared run order (runOrder.ts compareRunOrder)
               ORDER BY coalesce(nullif(e.run_order, 0), a.armband_key) NULLS LAST,
                        a.armband_key NULLS LAST,
                        coalesce(btrim(e.armband), '') COLLATE "und-x-icu",
                        e.id
             )::integer AS place
        FROM public.entries e
        CROSS JOIN LATERAL (
          SELECT private.run_order_armband_key(e.armband) AS armband_key
        ) a
       WHERE e.class_id = ANY (p_class_ids)
         AND e.deleted_at IS NULL
         -- waiting to run: in line and not in the ring (the in-ring dog is not in
         -- the waiting queue, runQueue INTENT)
         AND private.run_order_line_state(
               e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring,
               public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at)
             ) = 'waiting'
    ) w
    JOIN LATERAL (
      SELECT c.status,
             c.ring_phase,
             coalesce(c.scores_on_paper, NOT s.uses_device_scoring, false) AS on_paper,
             -- The quiet clock starts at the later of the last score / in-ring mark / phase
             -- change and the class's actual start. Never classes.updated_at: check-in and
             -- counter rollups bump it. NULL (neither exists) = not demonstrably quiet = live.
             greatest(ra.last_activity_at, c.actual_start_time) AS last_activity
        FROM public.classes c
        LEFT JOIN public.trials t ON t.id = c.trial_id
        LEFT JOIN public.shows s ON s.id = t.show_id
        LEFT JOIN private.class_ring_activity ra ON ra.class_id = c.id
       WHERE c.id = w.class_id
    ) cs ON true
   -- a dog with no run order set has no place yet, though it holds a slot in the count
   WHERE coalesce(w.run_order, 0) <> 0;
$$;

COMMENT ON FUNCTION public.entry_queue_places_for_classes(uuid[]) IS
  'MYK9-1578 / MYK9-1969 / MYK9-2391 / MYK9-2631: internal. 1-based place in the ringside waiting queue for every waiting entry of the given classes with a run order set, plus claim_state (live | paper | stale). Membership is private.run_order_line_state (an entry awaiting approval or a registration number is not in the queue) and the order is the shared run order of supabase/functions/_shared/runOrder.ts. The one rule behind get_my_entry_queue_places and show_dogs_limited_view. Not callable from the API: it returns any entry''s id.';

-- ACL restated, unchanged: internal only.
REVOKE ALL ON FUNCTION public.entry_queue_places_for_classes(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entry_queue_places_for_classes(uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.entry_queue_places_for_classes(uuid[]) FROM authenticated;

-- -----------------------------------------------------------------------------
-- TV board (replaces 20260904160000_exclude_absent_entries_from_class_rollup.sql)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tv_board_entries(
  p_show_id uuid,
  p_class_ids uuid[]
)
RETURNS TABLE (
  id uuid,
  class_id uuid,
  armband text,
  handler text,
  run_order integer,
  is_in_ring boolean,
  is_scored boolean,
  dog_name text,
  dog_call_name text,
  dog_image_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- One pass per entry: the rows are narrowed to the requested show and classes
  -- first, and each entry's held lookup and line verdict are computed once
  -- (MATERIALIZED), then reused to filter and to display.
  WITH scoped AS MATERIALIZED (
    SELECT
      e.id, e.class_id, e.dog_id, e.armband, e.handler, e.run_order,
      e.entry_status, e.check_in_status, e.result_status,
      COALESCE(e.is_scored, false) AS is_scored,
      COALESCE(e.is_in_ring, false) AS is_in_ring,
      public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at)
        AS held
    FROM public.entries AS e
    -- MYK9-2777: a live class whose live trial belongs to the requested show. This
    -- SECURITY DEFINER reader's WHERE clause is the only guard for anon, so the
    -- tombstones between the entry and the show are checked here too.
    JOIN public.classes AS c
      ON c.id = e.class_id
     AND c.deleted_at IS NULL
    JOIN public.trials AS t
      ON t.id = c.trial_id
     AND t.show_id = p_show_id
     AND t.deleted_at IS NULL
    WHERE e.show_id = p_show_id
      AND e.class_id = ANY (p_class_ids)
      AND e.deleted_at IS NULL
      AND EXISTS (
        SELECT 1
        FROM public.shows AS s
        WHERE s.id = p_show_id
          AND s.status IN ('published', 'upcoming', 'in_progress', 'completed')
          AND s.deleted_at IS NULL
      )
  ),
  judged AS MATERIALIZED (
    SELECT
      sc.*,
      private.run_order_armband_key(sc.armband) AS armband_key,
      private.run_order_line_state(
        sc.entry_status, sc.check_in_status, sc.result_status, sc.is_scored, sc.is_in_ring, sc.held
      ) AS state,
      -- The ring has not released it: scoring a dog marks it scored and its
      -- check-in completed (transitionToCompleted) but leaves is_in_ring set
      -- until the next dog is called, and the board keeps showing it in the
      -- ring until then. Only the score and that completed check-in are set
      -- aside; any other reason not to run still takes it off the board.
      (sc.is_scored
       AND sc.is_in_ring
       AND private.run_order_line_state(
             sc.entry_status,
             CASE WHEN lower(btrim(sc.check_in_status)) = 'completed' THEN NULL
                  ELSE sc.check_in_status END,
             sc.result_status, false, true, sc.held
           ) IS NOT NULL) AS ring_hold
    FROM scoped AS sc
  )
  SELECT
    j.id,
    j.class_id,
    j.armband,
    j.handler,
    j.run_order,
    j.state = 'in_ring' OR j.ring_hold,
    j.is_scored,
    d.name,
    d.call_name,
    d.image_url
  FROM judged AS j
  LEFT JOIN public.dogs AS d
    ON d.id = j.dog_id
   AND d.deleted_at IS NULL
  -- in the running line (waiting or in the ring), or the scored dog still in the ring
  WHERE j.state IS NOT NULL OR j.ring_hold
  -- the shared run order (runOrder.ts compareRunOrder)
  ORDER BY coalesce(nullif(j.run_order, 0), j.armband_key) NULLS LAST,
           j.armband_key NULLS LAST,
           coalesce(j.armband, '') COLLATE "und-x-icu",
           j.id;
$$;

COMMENT ON FUNCTION public.tv_board_entries(uuid, uuid[]) IS
  'MYK9-65 / MYK9-2631: the public TV board''s dogs for the given classes of a published show, read independently of the viewer. Only live classes of live trials of that show (MYK9-2777); only dogs in the running line (private.run_order_line_state), plus a scored dog still flagged in the ring; is_in_ring is the in-ring verdict. Ordered by the shared run order of supabase/functions/_shared/runOrder.ts.';

-- ACL restated, unchanged: the public board calls it as anon.
REVOKE ALL ON FUNCTION public.tv_board_entries(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tv_board_entries(uuid, uuid[]) TO anon, authenticated;

COMMIT;
