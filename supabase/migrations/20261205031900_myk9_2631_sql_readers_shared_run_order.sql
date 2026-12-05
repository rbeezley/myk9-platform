-- =============================================================================
-- MYK9-2631: the three SQL readers that list running dogs follow the shared
-- run-order rule (Rule 1, Phase 1b of docs/plan-one-rule-one-place.md)
-- =============================================================================
-- supabase/functions/_shared/runOrder.ts (MYK9-2630) is the ONE TypeScript rule
-- for which dogs are in the running line and in what order. SQL cannot import
-- it, so this migration restates it once, in two private helpers, and moves the
-- three readers onto them:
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
--       before (a display row; it holds no place in line).
--   emergency_packet_input  unchanged except its order: the shared comparator in
--       place of run_order NULLS LAST. The edge builder still applies the sheet
--       rule to every entry it returns.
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
-- generate-trial-packet, the TV board) need no change.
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
  SELECT
    e.id,
    e.class_id,
    e.armband,
    e.handler,
    e.run_order,
    ls.state = 'in_ring' OR ls.ring_hold,
    COALESCE(e.is_scored, false),
    d.name,
    d.call_name,
    d.image_url
  FROM public.entries AS e
  LEFT JOIN public.dogs AS d
    ON d.id = e.dog_id
   AND d.deleted_at IS NULL
  CROSS JOIN LATERAL (
    SELECT public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at)
             AS held,
           private.run_order_armband_key(e.armband) AS armband_key
  ) h
  CROSS JOIN LATERAL (
    SELECT private.run_order_line_state(
             e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring, h.held
           ) AS state,
           -- The ring has not released it: scoring a dog marks it scored and its
           -- check-in completed (transitionToCompleted) but leaves is_in_ring set
           -- until the next dog is called, and the board keeps showing it in the
           -- ring until then. Only the score and that completed check-in are set
           -- aside; any other reason not to run still takes it off the board.
           (COALESCE(e.is_scored, false)
            AND COALESCE(e.is_in_ring, false)
            AND private.run_order_line_state(
                  e.entry_status,
                  CASE WHEN lower(btrim(e.check_in_status)) = 'completed' THEN NULL
                       ELSE e.check_in_status END,
                  e.result_status, false, true, h.held
                ) IS NOT NULL) AS ring_hold
  ) ls
  WHERE e.show_id = p_show_id
    AND e.class_id = ANY (p_class_ids)
    AND e.deleted_at IS NULL
    -- in the running line (waiting or in the ring), or the scored dog still in the ring
    AND (ls.state IS NOT NULL OR ls.ring_hold)
    AND EXISTS (
      SELECT 1
      FROM public.shows AS s
      WHERE s.id = p_show_id
        AND s.status IN ('published', 'upcoming', 'in_progress', 'completed')
        AND s.deleted_at IS NULL
    )
  -- the shared run order (runOrder.ts compareRunOrder)
  ORDER BY coalesce(nullif(e.run_order, 0), h.armband_key) NULLS LAST,
           h.armband_key NULLS LAST,
           coalesce(e.armband, '') COLLATE "und-x-icu",
           e.id;
$$;

COMMENT ON FUNCTION public.tv_board_entries(uuid, uuid[]) IS
  'MYK9-65 / MYK9-2631: the public TV board''s dogs for the given classes of a published show, read independently of the viewer. Only dogs in the running line (private.run_order_line_state), plus a scored dog still flagged in the ring; is_in_ring is the in-ring verdict. Ordered by the shared run order of supabase/functions/_shared/runOrder.ts.';

-- ACL restated, unchanged: the public board calls it as anon.
REVOKE ALL ON FUNCTION public.tv_board_entries(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tv_board_entries(uuid, uuid[]) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- Packet input (replaces 20261125053700_myk9_2389_packet_input_entry_statuses.sql;
-- only armband_sort and the entries' ORDER BY change)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.emergency_packet_input(
  p_show_id     uuid,
  p_trial_date  date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  WITH show_row AS (
    SELECT s.id, s.name, s.organization, s.start_date, s.end_date, c.name AS club_name
    FROM public.shows s
    LEFT JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
    WHERE s.id = p_show_id
      AND s.deleted_at IS NULL
  ),
  trial_rows AS (
    SELECT
      t.id, t.date, t.name, t.trial_number, t.registry_id, t.trial_type,
      public.emergency_packet_registry_key(COALESCE(NULLIF(btrim(t.registry_id), ''), 'AKC'))
        AS registry_key
    FROM public.trials t
    WHERE t.show_id = p_show_id
      AND t.deleted_at IS NULL
      AND (p_trial_date IS NULL OR t.date = p_trial_date)
      AND COALESCE(t.status, '') <> 'cancelled'
  ),
  class_rows AS (
    SELECT
      cl.id, cl.trial_id, cl.name, cl.element, cl.level, cl.section, cl.class_number,
      cl.display_order, cl.start_time,
      cl.time_limit_seconds, cl.time_limit_area2_seconds, cl.time_limit_area3_seconds,
      cl.num_areas, cl.num_hides, cl.distraction_count,
      NULLIF(btrim(ja.judge_full_name), '') AS judge_display_name
    FROM public.classes cl
    JOIN trial_rows t ON t.id = cl.trial_id
    LEFT JOIN LATERAL (
      SELECT btrim(concat_ws(' ', p.first_name, p.last_name)) AS judge_full_name
      FROM public.judge_assignments a
      JOIN public.people p ON p.id = a.person_id AND p.deleted_at IS NULL
      WHERE a.class_id = cl.id
        AND a.status = 'confirmed'
      ORDER BY a.confirmed_at DESC NULLS LAST, a.created_at DESC
      LIMIT 1
    ) ja ON TRUE
    WHERE cl.deleted_at IS NULL
      AND COALESCE(cl.status, '') <> 'cancelled'
  ),
  entry_rows AS (
    SELECT
      e.id,
      NULLIF(btrim(COALESCE(NULLIF(btrim(ab.armband_number), ''), e.armband, '')), '')
        AS armband,
      -- MYK9-2631: the armband's ordering key, as runOrder.ts armbandOrderKey reads it.
      private.run_order_armband_key(COALESCE(NULLIF(btrim(ab.armband_number), ''), e.armband))
        AS armband_sort,
      e.run_order,
      COALESCE(
        d.call_name,
        'Dog ' || COALESCE(NULLIF(btrim(ab.armband_number), ''), NULLIF(btrim(e.armband), ''), '?')
      ) AS call_name,
      COALESCE(d.breed, '') AS breed,
      CASE
        WHEN NULLIF(btrim(e.handler), '') IS NOT NULL THEN btrim(e.handler)
        WHEN e.handler_id IS NOT NULL THEN
          COALESCE(NULLIF(btrim(concat_ws(' ', handler_person.first_name, handler_person.last_name)), ''), 'Unknown Handler')
        WHEN d.owner_id IS NOT NULL THEN
          COALESCE(NULLIF(btrim(concat_ws(' ', owner_person.first_name, owner_person.last_name)), ''), 'Unknown Handler')
        ELSE 'Unknown Handler'
      END AS handler,
      registration.registration_number,
      e.entry_status,
      e.check_in_status,
      e.result_status,
      cl.id AS class_id,
      cl.trial_id,
      cl.element AS class_element,
      cl.level   AS class_level,
      public.emergency_packet_section(cl.section) AS class_section
    FROM public.entries e
    JOIN class_rows cl ON cl.id = e.class_id
    JOIN trial_rows t ON t.id = cl.trial_id
    LEFT JOIN public.dogs d ON d.id = e.dog_id AND d.deleted_at IS NULL
    LEFT JOIN public.people handler_person
      ON handler_person.id = e.handler_id
     AND handler_person.deleted_at IS NULL
    LEFT JOIN public.people owner_person
      ON owner_person.id = d.owner_id
     AND owner_person.deleted_at IS NULL
    LEFT JOIN LATERAL (
      SELECT a2.armband_number
      FROM public.armbands a2
      WHERE a2.show_id = p_show_id
        AND a2.dog_id = e.dog_id
      ORDER BY a2.assigned_at DESC NULLS LAST
      LIMIT 1
    ) ab ON TRUE
    LEFT JOIN LATERAL (
      SELECT NULLIF(btrim(dr.registration_number), '') AS registration_number
      FROM public.dog_registrations dr
      WHERE dr.dog_id = e.dog_id
        AND public.emergency_packet_registry_key(dr.organization) = t.registry_key
      ORDER BY dr.is_primary DESC, dr.created_at ASC NULLS LAST, dr.id ASC
      LIMIT 1
    ) registration ON TRUE
    WHERE e.deleted_at IS NULL
      -- MYK9-2389: no entry-status filter here. Every entry comes back with its
      -- entryStatus / checkInStatus / resultStatus, and the edge builder applies
      -- the one shared sheet rule (sheetEntryState): it drops a declined entry and
      -- the source half of a move-up, and lists a withdrawn, absent, pulled or
      -- pending dog on the check-in sheet with its status and no run order.
      -- MYK9-1162: an entry awaiting a registration number holds its capacity
      -- place but is never listed. Mirrors entries_require_dog_registration()
      -- and isAwaitingRegistrationNumber: a live entry whose dog has no
      -- non-blank number for the trial's registry, outside the conformation
      -- puppy carve-out. An entry with no dog is not held.
      AND NOT (
        e.dog_id IS NOT NULL
        AND NOT (
          lower(COALESCE(t.trial_type, '')) LIKE '%conformation%'
          AND lower(concat_ws(' ', cl.name, cl.element, cl.level)) LIKE '%puppy%'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM public.dog_registrations held_dr
          WHERE held_dr.dog_id = e.dog_id
            AND NULLIF(btrim(held_dr.registration_number), '') IS NOT NULL
            AND public.emergency_packet_registry_key(held_dr.organization) = t.registry_key
        )
      )
  )
  SELECT jsonb_build_object(
    'show', (
      SELECT jsonb_build_object(
        'id', s.id,
        'name', COALESCE(s.name, ''),
        'clubName', s.club_name,
        'organization', s.organization,
        'startDate', COALESCE(s.start_date::date::text, ''),
        'endDate', COALESCE(s.end_date::date::text, s.start_date::date::text, '')
      )
      FROM show_row s
    ),
    'trials', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id,
        'date', COALESCE(t.date::text, ''),
        'name', COALESCE(t.name, 'Trial ' || COALESCE(t.trial_number, '')),
        'trialNumber', COALESCE(t.trial_number, ''),
        'registryId', COALESCE(t.registry_id::text, '')
      ) ORDER BY t.date, t.trial_number)
      FROM trial_rows t
    ), '[]'::jsonb),
    'classes', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', cl.id,
        'trialId', COALESCE(cl.trial_id::text, ''),
        'name', COALESCE(cl.name, concat_ws(' ', cl.element, cl.level, cl.section)),
        'element', COALESCE(cl.element, ''),
        'level', COALESCE(cl.level, ''),
        'section', public.emergency_packet_section(cl.section),
        'classNumber', cl.class_number,
        'displayOrder', cl.display_order,
        'judgeName', COALESCE(cl.judge_display_name, ''),
        'ringLabel', NULL,
        'startTime', cl.start_time,
        'timeLimitSeconds', cl.time_limit_seconds,
        'timeLimitArea2Seconds', cl.time_limit_area2_seconds,
        'timeLimitArea3Seconds', cl.time_limit_area3_seconds,
        'numAreas', cl.num_areas,
        'numHides', cl.num_hides,
        'distractionCount', cl.distraction_count
      ) ORDER BY cl.display_order NULLS LAST, cl.element, cl.level)
      FROM class_rows cl
    ), '[]'::jsonb),
    'entries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id,
        'armband', e.armband,
        'runOrder', e.run_order,
        'callName', e.call_name,
        'breed', e.breed,
        'handler', e.handler,
        'registrationNumber', e.registration_number,
        'entryStatus', e.entry_status,
        'checkInStatus', e.check_in_status,
        'resultStatus', e.result_status,
        'section', NULL,
        'classId', e.class_id,
        'trialId', e.trial_id,
        'classElement', e.class_element,
        'classLevel', e.class_level,
        'classSection', e.class_section
      -- MYK9-2631: the shared run order (runOrder.ts compareRunOrder): the run order, the
      -- armband in place of a missing or zero one, a dog with neither last; then the
      -- armband, its label, and the id.
      ) ORDER BY COALESCE(NULLIF(e.run_order, 0), e.armband_sort) NULLS LAST,
                 e.armband_sort NULLS LAST,
                 COALESCE(e.armband, '') COLLATE "und-x-icu",
                 e.id)
      FROM entry_rows e
    ), '[]'::jsonb)
  )
  WHERE EXISTS (SELECT 1 FROM show_row);
$$;

COMMENT ON FUNCTION public.emergency_packet_input(uuid, date) IS $comment$
  Emergency trial packet input as EmergencyPacketInput-shaped JSON. SECURITY DEFINER with soft-delete filters restated; performs NO authorization, so EXECUTE stays limited to service_role (MYK9-228). Judge names resolve through judge_assignments only (MYK9-479). Handler names prefer entry text, then the assigned person, then the dog's owner only when no handler identity is assigned (MYK9-603). Entries awaiting a registration number for the trial's registry are left out (MYK9-1162). Every other live entry is returned with entryStatus, checkInStatus and resultStatus; the edge builder applies the shared sheet rule (MYK9-2389). Entries come in the shared run order of supabase/functions/_shared/runOrder.ts (MYK9-2631).
$comment$;

REVOKE ALL ON FUNCTION public.emergency_packet_input(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.emergency_packet_input(uuid, date) TO service_role;

COMMIT;
