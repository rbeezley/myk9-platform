-- =============================================================================
-- MYK9-2780: look up registration only for dogs still in line
-- =============================================================================
-- 20261205161900_myk9_2631_sql_readers_shared_run_order.sql moved the place in
-- line and the TV board onto private.run_order_line_state, passing it the
-- server's held verdict (public.entry_awaiting_registration_number). Both
-- readers called that lookup for EVERY entry of the class, including scored,
-- absent and withdrawn dogs, whose place the verdict cannot change. Late in a
-- class that is most of the rows, on every board refresh and place-in-line read.
--
-- The held verdict is the LAST reason run_order_line_state takes a dog out of
-- line: every earlier branch returns NULL whatever p_held says, and the
-- in-line branches never read it. So
--
--   line_state(..., held) = CASE WHEN line_state(..., false) IS NULL THEN NULL
--                                WHEN held THEN NULL
--                                ELSE line_state(..., false) END
--
-- and each reader now judges the dog with held = false first, and asks for the
-- registration lookup (a SECURITY DEFINER function, never inlined) only inside
-- a CASE branch that runs for a dog still in line. A CASE evaluates its
-- branches lazily, so the out-of-line dogs never reach the lookup.
--
-- The TV board's scored-but-still-in-ring row (ring_hold) is judged the same
-- way: it too needs the lookup only when the dog would otherwise stay on the
-- board.
--
-- Output is unchanged; pinned by supabase/tests/myk9_2631_run_order_sql_readers_test.sql
-- (now also counting the lookups) and anon_tv_entry_soft_delete_test.sql.
--
-- Both functions keep their signature, return type, SECURITY DEFINER,
-- search_path and ACL; the ACLs are restated below.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Place in line (replaces 20261205161900_myk9_2631_sql_readers_shared_run_order.sql)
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
         -- the waiting queue, runQueue INTENT). Judged without the held verdict
         -- first; the registration lookup runs only for a dog that would wait
         -- (MYK9-2780). A CASE, not an AND, so the planner cannot reorder it.
         AND CASE
               WHEN private.run_order_line_state(
                      e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring,
                      false
                    ) = 'waiting'
               THEN NOT coalesce(
                      public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at),
                      false
                    )
               ELSE false
             END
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
  'MYK9-1578 / MYK9-1969 / MYK9-2391 / MYK9-2631 / MYK9-2780: internal. 1-based place in the ringside waiting queue for every waiting entry of the given classes with a run order set, plus claim_state (live | paper | stale). Membership is private.run_order_line_state (an entry awaiting approval or a registration number is not in the queue; the registration lookup runs only for a dog otherwise waiting) and the order is the shared run order of supabase/functions/_shared/runOrder.ts. The one rule behind get_my_entry_queue_places and show_dogs_limited_view. Not callable from the API: it returns any entry''s id.';

-- ACL restated, unchanged: internal only.
REVOKE ALL ON FUNCTION public.entry_queue_places_for_classes(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entry_queue_places_for_classes(uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.entry_queue_places_for_classes(uuid[]) FROM authenticated;

-- -----------------------------------------------------------------------------
-- TV board (replaces 20261205161900_myk9_2631_sql_readers_shared_run_order.sql)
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
  -- first, each entry's line verdict is computed once without the held verdict
  -- (MATERIALIZED), and the registration lookup runs only for the dogs that
  -- verdict keeps on the board (MYK9-2780).
  WITH scoped AS MATERIALIZED (
    SELECT
      e.id, e.class_id, e.dog_id, e.armband, e.handler, e.run_order,
      e.entry_status, e.check_in_status, e.result_status, e.deleted_at,
      COALESCE(e.is_scored, false) AS is_scored,
      COALESCE(e.is_in_ring, false) AS is_in_ring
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
  unheld AS MATERIALIZED (
    SELECT
      sc.*,
      private.run_order_armband_key(sc.armband) AS armband_key,
      -- the line verdict as if the dog were not held
      private.run_order_line_state(
        sc.entry_status, sc.check_in_status, sc.result_status, sc.is_scored, sc.is_in_ring, false
      ) AS state_if_unheld,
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
             sc.result_status, false, true, false
           ) IS NOT NULL) AS ring_hold_if_unheld
    FROM scoped AS sc
  ),
  judged AS MATERIALIZED (
    SELECT
      u.*,
      -- the registration lookup, only for a dog the board would otherwise list
      CASE
        WHEN u.state_if_unheld IS NOT NULL OR u.ring_hold_if_unheld
        THEN coalesce(
               public.entry_awaiting_registration_number(u.dog_id, u.class_id, u.entry_status, u.deleted_at),
               false
             )
        ELSE false
      END AS held
    FROM unheld AS u
  )
  SELECT
    j.id,
    j.class_id,
    j.armband,
    j.handler,
    j.run_order,
    NOT j.held AND (j.state_if_unheld = 'in_ring' OR j.ring_hold_if_unheld),
    j.is_scored,
    d.name,
    d.call_name,
    d.image_url
  FROM judged AS j
  LEFT JOIN public.dogs AS d
    ON d.id = j.dog_id
   AND d.deleted_at IS NULL
  -- in the running line (waiting or in the ring), or the scored dog still in the
  -- ring; a held dog is neither
  WHERE NOT j.held
    AND (j.state_if_unheld IS NOT NULL OR j.ring_hold_if_unheld)
  -- the shared run order (runOrder.ts compareRunOrder)
  ORDER BY coalesce(nullif(j.run_order, 0), j.armband_key) NULLS LAST,
           j.armband_key NULLS LAST,
           coalesce(j.armband, '') COLLATE "und-x-icu",
           j.id;
$$;

COMMENT ON FUNCTION public.tv_board_entries(uuid, uuid[]) IS
  'MYK9-65 / MYK9-2631 / MYK9-2780: the public TV board''s dogs for the given classes of a published show, read independently of the viewer. Only live classes of live trials of that show (MYK9-2777); only dogs in the running line (private.run_order_line_state), plus a scored dog still flagged in the ring; is_in_ring is the in-ring verdict. The registration lookup runs only for a dog the board would otherwise list. Ordered by the shared run order of supabase/functions/_shared/runOrder.ts.';

-- ACL restated, unchanged: the public board calls it as anon.
REVOKE ALL ON FUNCTION public.tv_board_entries(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tv_board_entries(uuid, uuid[]) TO anon, authenticated;

COMMIT;
