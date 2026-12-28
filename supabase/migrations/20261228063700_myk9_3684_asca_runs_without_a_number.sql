-- MYK9-3684: an ASCA dog needs no registration number to compete.
--
-- ASCA Scent Detection rules (June 2026) 15.1.3: a dog needs a QTracker number
-- only to have its titles tracked. The held-entry rule (MYK9-1162) applied to
-- every registry, so an ASCA dog with no number dropped off the run list,
-- scoresheets, ringside and the Before-trial packet, and could not be scored.
--
-- One new condition, "not an ASCA trial", in each copy of the rule. AKC and UKC
-- are unchanged. Every body below is the latest definition otherwise verbatim:
--   * entries_require_dog_registration()      20261014214300
--   * entry_awaiting_registration_number()    20261014214300
--   * emergency_packet_input()                20261125053700
--   * view_authenticated_entry_results        20261225224700
--   * entry_queue_places_for_classes()        20261221223100
-- CREATE OR REPLACE keeps each object's grants and comment; they are restated
-- where the migration contracts ask for them. The scoring guard
-- and the run-order readers call the function, so they follow it.
--
-- Rollback: re-apply those five definitions, then run the touch at the end.

BEGIN;

CREATE OR REPLACE FUNCTION public.entries_require_dog_registration()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_trial_id     uuid;
  v_registry     text;
  v_trial_type   text;
  v_class_meta   text;
  v_has_number   boolean;
BEGIN
  IF NEW.dog_id IS NULL OR NEW.class_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT
    t.id,
    coalesce(nullif(btrim(t.registry_id), ''), 'AKC'),
    coalesce(t.trial_type, ''),
    lower(concat_ws(' ', c.name, c.element, c.level))
  INTO v_trial_id, v_registry, v_trial_type, v_class_meta
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = NEW.class_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- MYK9-1162: the person who manages the trial may enter a dog whose number
  -- has not arrived (a mail-in with a missing or illegible number). The entry
  -- holds its capacity place and stays off paperwork until the number exists
  -- (isAwaitingRegistrationNumber). auth.uid() still reflects the caller's JWT
  -- inside this SECURITY DEFINER function, so self-service exhibitors fail as
  -- before and a secretary's offline upload passes under the same identity.
  IF public.can_manage_trial(v_trial_id) THEN
    RETURN NEW;
  END IF;

  -- MYK9-3684: ASCA does not require a number to compete (rules 15.1.3), only
  -- to have titles tracked.
  IF btrim(v_registry) = 'ASCA' THEN
    RETURN NEW;
  END IF;

  -- Conformation puppy classes may be entered before registration completes.
  IF lower(v_trial_type) LIKE '%conformation%' AND v_class_meta LIKE '%puppy%' THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.dog_registrations r
    WHERE r.dog_id = NEW.dog_id
      AND btrim(coalesce(r.registration_number, '')) <> ''
      AND public.normalize_registry_organization(r.organization)
          = public.normalize_registry_organization(v_registry)
  )
  INTO v_has_number;

  IF NOT v_has_number THEN
    RAISE EXCEPTION
      'This dog has no % registration number. A registration number is required to enter.',
      v_registry
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.entries_require_dog_registration() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.entry_awaiting_registration_number(
  p_dog_id uuid,
  p_class_id uuid,
  p_entry_status text,
  p_deleted_at timestamptz
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT p_dog_id IS NOT NULL
     AND p_deleted_at IS NULL
     AND coalesce(p_entry_status, '') NOT IN ('withdrawn', 'scratched', 'absent', 'moved', 'not_accepted')
     AND EXISTS (
       SELECT 1
         FROM public.classes c
         JOIN public.trials t ON t.id = c.trial_id
        WHERE c.id = p_class_id
          -- MYK9-3684: an ASCA trial never holds an entry for its number.
          AND btrim(coalesce(t.registry_id, '')) <> 'ASCA'
          AND NOT (
            lower(coalesce(t.trial_type, '')) LIKE '%conformation%'
            AND lower(concat_ws(' ', c.name, c.element, c.level)) LIKE '%puppy%'
          )
          AND NOT EXISTS (
            SELECT 1
              FROM public.dog_registrations r
             WHERE r.dog_id = p_dog_id
               AND btrim(coalesce(r.registration_number, '')) <> ''
               AND public.normalize_registry_organization(r.organization)
                   = public.normalize_registry_organization(coalesce(nullif(btrim(t.registry_id), ''), 'AKC'))
          )
     );
$$;

REVOKE ALL ON FUNCTION public.entry_awaiting_registration_number(uuid, uuid, text, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entry_awaiting_registration_number(uuid, uuid, text, timestamptz)
  TO authenticated, service_role;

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
      CASE
        WHEN COALESCE(NULLIF(btrim(ab.armband_number), ''), e.armband, '') ~ '^\s*[0-9]'
          THEN NULLIF(substring(btrim(COALESCE(NULLIF(btrim(ab.armband_number), ''), e.armband, '')) from '^[0-9]{1,9}'), '')::int
        ELSE NULL
      END AS armband_sort,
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
        -- MYK9-3684: an ASCA trial never holds an entry for its number.
        AND t.registry_key <> 'ASCA'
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
      ) ORDER BY e.run_order NULLS LAST, e.armband_sort NULLS LAST, e.armband)
      FROM entry_rows e
    ), '[]'::jsonb)
  )
  WHERE EXISTS (SELECT 1 FROM show_row);
$$;

REVOKE ALL ON FUNCTION public.emergency_packet_input(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.emergency_packet_input(uuid, date) TO service_role;

CREATE OR REPLACE VIEW public.view_authenticated_entry_results
  WITH (security_invoker = false)
AS
WITH caller_context AS MATERIALIZED (
  -- MYK9-1757: explicit columns (the view lint bans SELECT * in a new view migration); these are
  -- the 13 columns the function returns (20260830240000, its latest definition).
  SELECT
    c.auth_user_id,
    c.person_id,
    c.is_site_admin,
    c.has_manager_role,
    c.managed_club_ids,
    c.managed_show_ids,
    c.assigned_class_ids,
    c.steward_show_ids,
    c.steward_club_ids,
    c.claim_kind,
    c.claim_show_id,
    c.claim_role,
    c.claim_generation_current
  FROM private.entry_results_caller_context() AS c
),
-- MYK9-1369: the shows where the caller has a live, non-withdrawn entry as
-- handler, dog owner or dog co-owner. Depends on caller_context only, and
-- MATERIALIZED guarantees one evaluation per query. Three UNION ALL arms, one
-- per role, so each is an index lookup on the caller's own rows
-- (entries_active_handler_id_idx; dogs_owner_id_idx / dogs_co_owner_id_idx ->
-- entries_active_dog_id_idx) rather than an OR across the join, which would
-- scan every live entry on the platform. The union is the same set the old
-- `handler OR own_dog.owner OR own_dog.co_owner` over entries LEFT JOIN dogs
-- admitted: an entry with no dog row can match only through its handler arm.
exhibitor_shows AS MATERIALIZED (
  SELECT COALESCE(
    (
      SELECT array_agg(DISTINCT own.show_id)
      FROM (
        SELECT own_e.show_id
        FROM public.entries own_e
        WHERE own_e.handler_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
        UNION ALL
        SELECT own_e.show_id
        FROM public.dogs own_dog
        JOIN public.entries own_e ON own_e.dog_id = own_dog.id
        WHERE own_dog.owner_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
        UNION ALL
        SELECT own_e.show_id
        FROM public.dogs own_dog
        JOIN public.entries own_e ON own_e.dog_id = own_dog.id
        WHERE own_dog.co_owner_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
      ) own
    ),
    ARRAY[]::uuid[]
  ) AS show_ids
  FROM caller_context ctx0
)
SELECT
  e.id,
  e.dog_id,
  e.class_id,
  e.show_id,
  e.trial_id,
  e.handler_id,
  e.entry_status,
  CASE WHEN access.can_view_admin THEN e.payment_status END AS payment_status,
  e.handler,
  (CASE WHEN access.can_view_admin THEN e.entry_fee END)::numeric(10,2) AS entry_fee,
  e.submitted_at,
  CASE WHEN access.can_view_admin THEN e.special_requests END AS special_requests,
  e.armband,
  e.run_order,
  e.jump_height,
  e.preferred_judge,
  e.move_up_requested,
  e.is_scored,
  e.is_in_ring,
  CASE WHEN access.can_view_scores OR vis.qualification_visible THEN e.result_status END AS result_status,
  -- MYK9-3440: the four run stamps follow the class time release, like search_time_seconds.
  -- Show staff (scores, steward, ringside passcode session) keep them: the run order needs them.
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.ring_entry_time END AS ring_entry_time,
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.ring_exit_time END AS ring_exit_time,
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.scoring_started_at END AS scoring_started_at,
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.scoring_completed_at END AS scoring_completed_at,
  CASE WHEN access.can_view_scores OR vis.time_visible THEN e.search_time_seconds END AS search_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area1_time_seconds END AS area1_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area2_time_seconds END AS area2_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area3_time_seconds END AS area3_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area4_time_seconds END AS area4_time_seconds,
  CASE WHEN access.can_view_scores THEN e.total_correct_finds END AS total_correct_finds,
  CASE WHEN access.can_view_scores THEN e.total_incorrect_finds END AS total_incorrect_finds,
  CASE WHEN access.can_view_scores OR vis.faults_visible THEN e.total_faults END AS total_faults,
  CASE WHEN access.can_view_scores THEN e.no_finish_count END AS no_finish_count,
  CASE WHEN access.can_view_scores THEN e.area1_correct END AS area1_correct,
  CASE WHEN access.can_view_scores THEN e.area1_incorrect END AS area1_incorrect,
  CASE WHEN access.can_view_scores THEN e.area1_faults END AS area1_faults,
  CASE WHEN access.can_view_scores THEN e.area2_correct END AS area2_correct,
  CASE WHEN access.can_view_scores THEN e.area2_incorrect END AS area2_incorrect,
  CASE WHEN access.can_view_scores THEN e.area2_faults END AS area2_faults,
  CASE WHEN access.can_view_scores THEN e.area3_correct END AS area3_correct,
  CASE WHEN access.can_view_scores THEN e.area3_incorrect END AS area3_incorrect,
  CASE WHEN access.can_view_scores THEN e.area3_faults END AS area3_faults,
  CASE WHEN access.can_view_scores OR vis.time_visible THEN e.total_score END AS total_score,
  CASE WHEN access.can_view_scores THEN e.points_earned END AS points_earned,
  CASE WHEN access.can_view_scores THEN e.points_possible END AS points_possible,
  CASE WHEN access.can_view_scores THEN e.bonus_points END AS bonus_points,
  CASE WHEN access.can_view_scores THEN e.penalty_points END AS penalty_points,
  CASE WHEN access.can_view_scores THEN e.time_over_limit END AS time_over_limit,
  CASE WHEN access.can_view_scores THEN e.time_limit_exceeded_seconds END AS time_limit_exceeded_seconds,
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.final_placement END AS final_placement,
  CASE WHEN access.can_view_scores THEN e.judge_notes END AS judge_notes,
  CASE WHEN access.can_view_scores THEN e.judge_signature END AS judge_signature,
  CASE WHEN access.can_view_scores THEN e.judge_signature_timestamp END AS judge_signature_timestamp,
  CASE WHEN access.can_view_scores THEN e.disqualification_reason END AS disqualification_reason,
  CASE WHEN access.can_view_scores THEN e.has_video_review END AS has_video_review,
  CASE WHEN access.can_view_scores THEN e.video_review_notes END AS video_review_notes,
  e.license_key,
  e.local_id,
  e.sync_version,
  e.last_synced_at,
  e.created_at,
  GREATEST(
    e.updated_at,
    -- MYK9-3333: the class inputs the view reads (name, level, element, results_released_at, trial_id),
    -- not classes.updated_at, which every score's progress rollup moves.
    COALESCE(c.results_inputs_updated_at, c.updated_at),
    sh.updated_at,
    show_vis.updated_at,
    trial_vis.updated_at,
    class_vis.updated_at,
    -- MYK9-969: every input to the privacy mask moves the row (see the
    -- header's input table): tied people's profiles and people rows, the
    -- dog's ownership, and the one-time epoch of this migration.
    consent.profiles_updated_at,
    d.updated_at,
    (SELECT max(epoch.updated_at) FROM private.results_privacy_epoch epoch),
    -- MYK9-1476: the caller's own role set is an input to the mask too
    -- (can_view_scores, steward, club-manager arms read user_roles). A grant,
    -- revoke, deactivation, hard delete or expiry moves every row THIS caller
    -- reads and no other caller's; see private.entry_results_caller_access_epoch().
    (SELECT private.entry_results_caller_access_epoch()),
    -- MYK9-1162: changing the trial's registry flips awaiting_registration_number
    -- for every entry in it, so the trial moves the row for the replication
    -- cursor (updated_at, id). Registration changes do not appear here: a
    -- DELETE cannot be seen by a max(updated_at), so
    -- trg_dog_registrations_touch_entries bumps the dog's entries instead.
    held_trial.updated_at
  ) AS updated_at,
  e.deleted_at,
  CASE WHEN access.can_view_admin THEN e.deleted_by END AS deleted_by,
  e.check_in_status,
  CASE WHEN access.can_view_admin THEN e.payment_method END AS payment_method,
  e.entry_source,
  e.is_day_of_show,
  e.registration_id,
  CASE WHEN access.can_view_admin THEN e.withdrawal_reason END AS withdrawal_reason,
  (CASE WHEN access.can_view_admin THEN e.refund_amount END)::numeric(10,2) AS refund_amount,
  CASE WHEN access.can_view_admin THEN e.refund_notes END AS refund_notes,
  CASE WHEN access.can_view_admin THEN e.refunded_at END AS refunded_at,
  CASE WHEN access.can_view_admin THEN e.stripe_payment_intent_id END AS stripe_payment_intent_id,
  CASE WHEN access.can_view_admin THEN e.comped END AS comped,
  CASE WHEN access.can_view_admin THEN e.comped_reason END AS comped_reason,
  (CASE WHEN access.can_view_admin THEN e.discount_amount END)::numeric(10,2) AS discount_amount,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_sent_at END AS confirmation_email_sent_at,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_message_id END AS confirmation_email_message_id,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_status END AS confirmation_email_status,
  e.version,
  CASE
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'qualified'  THEN 'Q'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'nq'         THEN 'NQ'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'absent'     THEN 'ABS'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'excused'    THEN 'EX'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'disqualified' THEN 'DQ'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'withdrawn'  THEN 'WD'
    ELSE NULL
  END AS result_text,
  d.name AS dog_name,
  d.call_name AS dog_call_name,
  d.breed AS dog_breed,
  d.image_url AS dog_image_url,
  c.name AS class_name,
  c.level AS class_level,
  c.element AS class_element,
  c.results_released_at AS class_results_released_at,
  sh.name AS show_name,
  sh.start_date AS show_start_date,
  sh.organization AS show_organization,
  access.is_own_entry AS is_own_entry,
  -- Secretary payment bookkeeping. Masked by `can_view_admin` exactly like the
  -- other payment columns above; appended at the END of the select list because
  -- CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.payment_reference END AS payment_reference,
  CASE WHEN access.can_view_admin THEN e.payment_received_on END AS payment_received_on,
  CASE WHEN access.can_view_admin THEN e.payment_notes END AS payment_notes,
  -- MYK9-632: the ENUMERATED withdrawal reason, beside the free-text
  -- `withdrawal_reason` above and masked by the same `can_view_admin` (a show
  -- manager, or the entry's own exhibitor). Appended at the END of the select
  -- list because CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.withdrawal_reason_code END AS withdrawal_reason_code,
  -- MYK9-639: the supersession link. Structural, not financial, so it is NOT
  -- masked by can_view_admin -- it is the same kind of fact as e.class_id, and
  -- anyone this view already admits to the row may know which entry this one
  -- replaced. Appended at the END of the select list because CREATE OR REPLACE
  -- VIEW may only add columns there.
  e.moved_from_entry_id,
  -- MYK9-659: the ORDER's human reference. `enrollments.confirmation_number`
  -- is NOT NULL and defaulted from generate_confirmation_number(), and
  -- submit_show_entries always writes entries.registration_id, so every
  -- order the app creates has one. It reached the client only through the
  -- PostgREST `registration:registration_id(...)` embed, which the offline
  -- replica path cannot make -- so the same order printed `Confirmation #:
  -- MK9-000146` online and a raw enrollment UUID offline.
  --
  -- NOT the sibling of `payment_reference` above. That is an `entries` column,
  -- also reachable under `entries` RLS; this is a CROSS-TABLE column from
  -- `public.enrollments`, reached by an owner-run LEFT JOIN that evaluates no
  -- `enrollments` policy, so `access.can_view_admin` is its ONLY guard -- and
  -- a different predicate from `enrollments_select`, which matches the
  -- enrollment's own handler_id. Deliberate: the order reference belongs to
  -- whoever the ENTRY belongs to, so the entry's handler or the dog's owner
  -- sees the reference of the order their entry is on, even when another
  -- person placed it. Both client read paths apply that one rule.
  --
  -- Appended at the END of the select list because CREATE OR REPLACE VIEW may
  -- only add columns there.
  CASE WHEN access.can_view_admin THEN en.confirmation_number END AS registration_confirmation_number,
  -- MYK9-969: TRUE when this row's results are private and the caller is
  -- neither show staff nor a person tied to the entry, so every result column
  -- above arrived NULL for that reason (not because results are unreleased).
  -- Appended at the END: CREATE OR REPLACE VIEW may only add columns there.
  privacy.masked AS results_private,
  -- MYK9-1162: TRUE when this live entry's dog has no registration number for
  -- the trial's registry (a held entry). Computed here, server-side, so a ringside
  -- device that cannot read dog_registrations (RLS, passcode sessions) still knows.
  -- Not masked: it names no registration data.
  -- MYK9-3260: public.entry_awaiting_registration_number(), written inline. The function
  -- is a SQL SECURITY DEFINER with a SET clause, so it is never inlined and ran as a fresh
  -- call per row (about 0.1 ms each: 68 of 89 ms for a 517-entry show), and
  -- normalize_registry_organization() inside it ran per registration row the same way. Same
  -- predicate, same owner-run reads (this view is owner-run, like the function);
  -- supabase/tests/myk9_3260_entry_results_inline_parity_test.sql holds it equal to the
  -- function and to normalize_registry_organization().
  (
    e.dog_id IS NOT NULL
    AND e.deleted_at IS NULL
    AND coalesce(e.entry_status, '') NOT IN ('withdrawn', 'scratched', 'absent', 'moved', 'not_accepted')
    -- MYK9-3336: the class and trial are the ones joined below (`c`, `held_trial`); a
    -- second classes/trials lookup ran per row.
    AND c.id IS NOT NULL
    AND held_trial.id IS NOT NULL
    -- MYK9-3684: an ASCA trial never holds an entry for its number.
    AND btrim(coalesce(held_trial.registry_id, '')) <> 'ASCA'
    AND NOT (
      lower(coalesce(held_trial.trial_type, '')) LIKE '%conformation%'
      AND lower(concat_ws(' ', c.name, c.element, c.level)) LIKE '%puppy%'
    )
    AND NOT EXISTS (
           SELECT 1
             FROM public.dog_registrations held_r
            WHERE held_r.dog_id = e.dog_id
              AND btrim(coalesce(held_r.registration_number, '')) <> ''
              AND (CASE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(held_r.organization, ''), '\(.*$', '')))
                    WHEN '' THEN NULL
                    WHEN 'AMERICAN KENNEL CLUB' THEN 'AKC'
                    WHEN 'UNITED KENNEL CLUB' THEN 'UKC'
                    WHEN 'AUSTRALIAN SHEPHERD CLUB OF AMERICA' THEN 'ASCA'
                    WHEN 'CANADIAN KENNEL CLUB' THEN 'CKC'
                    WHEN 'FEDERATION CYNOLOGIQUE INTERNATIONALE' THEN 'FCI'
                    ELSE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(held_r.organization, ''), '\(.*$', '')))
                  END)
                  = (CASE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(coalesce(nullif(btrim(held_trial.registry_id), ''), 'AKC'), ''), '\(.*$', '')))
                      WHEN '' THEN NULL
                      WHEN 'AMERICAN KENNEL CLUB' THEN 'AKC'
                      WHEN 'UNITED KENNEL CLUB' THEN 'UKC'
                      WHEN 'AUSTRALIAN SHEPHERD CLUB OF AMERICA' THEN 'ASCA'
                      WHEN 'CANADIAN KENNEL CLUB' THEN 'CKC'
                      WHEN 'FEDERATION CYNOLOGIQUE INTERNATIONALE' THEN 'FCI'
                      ELSE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(coalesce(nullif(btrim(held_trial.registry_id), ''), 'AKC'), ''), '\(.*$', '')))
                    END)
    )
  ) AS awaiting_registration_number,
  -- MYK9-1473: the tie marker and the secretary's recorded order, masked
  -- EXACTLY like final_placement (the ranking they explain): visible to the
  -- people who can see scores, and to everyone else only when the placement is
  -- visible to them. Appended at the END because CREATE OR REPLACE VIEW may
  -- only add columns there.
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.placement_tie END AS placement_tie,
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.placement_tiebreak END AS placement_tiebreak,
  -- MYK9-1637: masked like payment_status and refund_amount. Appended at the END
  -- because CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.card_paid END AS card_paid,
  -- MYK9-1757: WHO flagged a pull ('exhibitor' | 'staff'), stamped by the server and NOT masked
  -- (like check_in_status it names no money or result). Appended at the END because CREATE OR
  -- REPLACE VIEW may only add columns there.
  e.check_in_pulled_by,
  -- MYK9-2068: Nationals' Area 5 time and UKC's element time, gated exactly like
  -- area4_time_seconds above. Appended at the END because CREATE OR REPLACE VIEW
  -- may only add columns there.
  CASE WHEN access.can_view_scores THEN e.area5_time_seconds END AS area5_time_seconds,
  CASE WHEN access.can_view_scores THEN e.element_time_seconds END AS element_time_seconds,
  -- MYK9-2786 (owner decision, 2026-12-05): TRUE once the dog is done in this class:
  -- scored, or a recorded absent / excused / disqualified result: exactly the run order's
  -- ACCOUNTED_RESULT_STATUSES (supabase/functions/_shared/runOrder.ts), so the flag and a visible
  -- result always agree. A recorded Withdrawn result counts too (MYK9-2770). NOT masked:
  -- it says only "done", the same fact the unmasked is_scored already gives for a scored
  -- dog, and never which outcome (result_status and result_text stay masked above). The
  -- exhibitor's screens read it to take a finished dog out of line before results are
  -- released. Appended at the END because CREATE OR REPLACE VIEW may only add columns there.
  -- MYK9-3260: private.entry_is_accounted(), written inline (its SET clause kept it from
  -- inlining, so it ran as a call per row). Held equal to the function by the parity test.
  (
    coalesce(e.is_scored, false)
    OR lower(btrim(coalesce(e.result_status, ''))) IN ('absent', 'excused', 'disqualified', 'withdrawn')
  ) AS is_finished,
  -- MYK9-3567: masked like withdrawal_reason_code. Appended at the END because CREATE OR
  -- REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.left_before_acceptance END AS left_before_acceptance
FROM public.entries e
LEFT JOIN public.enrollments en ON en.id = e.registration_id
LEFT JOIN public.dogs d ON d.id = e.dog_id
LEFT JOIN public.classes c ON c.id = e.class_id
LEFT JOIN public.trials held_trial ON held_trial.id = c.trial_id
LEFT JOIN public.shows sh ON sh.id = e.show_id
LEFT JOIN public.show_visibility_settings show_vis ON show_vis.show_id = e.show_id
LEFT JOIN public.trial_visibility_overrides trial_vis ON trial_vis.trial_id = c.trial_id
LEFT JOIN public.class_visibility_overrides class_vis ON class_vis.class_id = e.class_id
CROSS JOIN caller_context ctx
CROSS JOIN exhibitor_shows
LEFT JOIN private.class_result_visibility cvr ON cvr.class_id = e.class_id
-- MYK9-126: `vis` keeps its four column names, so every downstream reference
-- above is byte-identical to 20260902130000. The COALESCE reproduces the
-- function's fail-closed RETURN for an unknown or trial-less class, which a
-- LEFT JOIN would otherwise surface as NULL.
CROSS JOIN LATERAL (
  SELECT
    COALESCE(cvr.placement_visible, false)     AS placement_visible,
    COALESCE(cvr.qualification_visible, false) AS qualification_visible,
    COALESCE(cvr.time_visible, false)          AS time_visible,
    COALESCE(cvr.faults_visible, false)        AS faults_visible
) AS cascade_vis
CROSS JOIN LATERAL (
  SELECT
    (
      sh.id IS NOT NULL
      AND (
        -- MYK9-329: a club-less show is site-admin only. The former arm that
        -- admitted any holder of a manager role when the show had no club handed every
        -- club admin and secretary on the platform can_manage (and therefore
        -- can_view_admin: payment_status, entry_fee, judge_notes, ...) on any
        -- show with no club. MYK9-258 (20260828230000) removed that semantics
        -- from can_manage_show / manageable_show_ids / get_entries_for_export;
        -- this view was re-emitted with the old arm and left behind. Parity
        -- with can_manage_show() is restored here.
        ctx.is_site_admin
        OR sh.club_id = ANY(ctx.managed_club_ids)
        OR e.show_id = ANY(ctx.managed_show_ids)
      )
    ) AS can_manage,
    e.class_id = ANY(ctx.assigned_class_ids) AS is_assigned_judge,
    (
      e.show_id = ANY(ctx.steward_show_ids)
      OR sh.club_id = ANY(ctx.steward_club_ids)
    ) AS is_show_steward,
    -- MYK9-3336: `d` is the entry's dog, joined below. COALESCE keeps the old EXISTS
    -- value (false, never NULL) on the owner arm.
    (
      ctx.person_id = e.handler_id
      OR COALESCE(d.owner_id = ctx.person_id, false)
    ) AS is_own_entry,
    COALESCE(e.show_id = ANY(exhibitor_shows.show_ids), false) AS is_show_exhibitor,
    (
      ctx.claim_kind = 'ringside_passcode'
      AND ctx.claim_show_id = e.show_id::text
      AND ctx.claim_generation_current
    ) AS claim_show_match,
    ctx.claim_role
) AS flags
CROSS JOIN LATERAL (
  SELECT
    flags.can_manage,
    flags.is_assigned_judge,
    flags.is_show_steward,
    flags.is_own_entry,
    flags.is_show_exhibitor,
    (flags.claim_show_match AND flags.claim_role IN ('judge', 'steward', 'admin')) AS is_ringside_claim,
    (
      flags.can_manage
      OR flags.is_assigned_judge
      OR (flags.claim_show_match AND flags.claim_role IN ('judge', 'admin'))
    ) AS can_view_scores,
    (flags.can_manage OR flags.is_own_entry) AS can_view_admin
) AS access
-- MYK9-969: results privacy. An entry's results are PUBLIC only when the show
-- is not private AND every person tied to the entry (the dog's owner and
-- co-owner, the entry's handler) has opted in on their own account. Most
-- private wins; an entry with no tied person, or a tied person with no
-- account, stays private (nobody opted in).
--
-- The opt-in is read through the person's OWN account: people.auth_user_id ->
-- exhibitor_profiles.auth_user_id (unique on both sides). It is never read via
-- exhibitor_profiles.person_id, which the row's own user may rewrite under the
-- self-only UPDATE policy -- keying on it would let anyone opt a stranger in.
CROSS JOIN LATERAL (
  SELECT
    bool_and(COALESCE(tep.results_public, false)) AS all_opted_in,
    -- people.updated_at too: relinking an account changes WHICH profile
    -- counts, and a deleted profile touches its person (trigger above).
    max(GREATEST(tep.updated_at, tp.updated_at)) AS profiles_updated_at
  FROM unnest(ARRAY[d.owner_id, d.co_owner_id, e.handler_id]) AS tied(person_id)
  LEFT JOIN public.people tp ON tp.id = tied.person_id
  LEFT JOIN public.exhibitor_profiles tep ON tep.auth_user_id = tp.auth_user_id
  WHERE tied.person_id IS NOT NULL
) AS consent
CROSS JOIN LATERAL (
  SELECT
    (
      (COALESCE(show_vis.results_private, false) OR consent.all_opted_in IS NOT TRUE)
      -- COALESCE: the claim arms are NULL (not false) for a caller with no
      -- ringside claim, and a NULL here would leave results_private NULL.
      AND NOT COALESCE(
        -- Show staff see every result: manager, the class's judge, a steward,
        -- and a current ringside judge/steward/admin passcode session.
        access.can_view_scores
        OR access.is_show_steward
        OR access.is_ringside_claim
        -- The people tied to the entry see their own results.
        OR access.is_own_entry
        OR (ctx.person_id IS NOT NULL AND ctx.person_id = d.co_owner_id),
        false
      )
    ) AS masked
) AS privacy
-- The cascade-visible flags, with privacy applied on top. Every result column
-- above reads `vis`, so masking here leaves their expressions byte-identical.
-- can_view_scores already short-circuits those columns for staff.
CROSS JOIN LATERAL (
  SELECT
    cascade_vis.placement_visible     AND NOT privacy.masked AS placement_visible,
    cascade_vis.qualification_visible AND NOT privacy.masked AS qualification_visible,
    cascade_vis.time_visible          AND NOT privacy.masked AS time_visible,
    cascade_vis.faults_visible        AND NOT privacy.masked AS faults_visible
) AS vis
WHERE (e.deleted_at IS NULL OR access.is_own_entry)
  AND (
    access.can_manage
    OR access.is_assigned_judge
    OR access.is_show_steward
    OR access.is_own_entry
    OR access.is_show_exhibitor
    OR access.is_ringside_claim
  );

COMMENT ON VIEW public.view_authenticated_entry_results IS
  'Authenticated entry results. Scored columns stay gated by can_view_scores and '
  'payment columns by can_view_admin, which now also masks the enumerated '
  'withdrawal_reason_code beside the free-text withdrawal_reason (MYK9-632). A '
  'club-less show is manageable by site admins only (MYK9-258 / MYK9-329). Class '
  'result visibility resolves once per class via private.class_result_visibility '
  '(MYK9-126). moved_from_entry_id (MYK9-639) is unmasked: it is structural provenance, like class_id. registration_confirmation_number (MYK9-659) is appended after it and is NOT a sibling of payment_reference: it is a cross-table column from public.enrollments, reached by an owner-run LEFT JOIN that evaluates no enrollments policy, so can_view_admin is its ONLY guard -- a different predicate from enrollments_select, which matches the enrollment''s own handler_id. That is deliberate: the order reference belongs to whoever the ENTRY belongs to, so the entry''s handler or the dog''s owner sees the reference of the order their entry is on, even when another person placed it, and both client read paths apply that one rule. MYK9-969 results privacy: an entry''s results are public only when the show is not private (show_visibility_settings.results_private) and every tied person (dog owner, co-owner, handler) has exhibitor_profiles.results_public; otherwise every result column is NULL for a caller who is neither show staff nor a tied person, and results_private says so. Staff paths (can_view_scores, stewards, ringside staff claims) are unaffected. The view remains security_invoker = false. awaiting_registration_number (MYK9-1162) is appended last: TRUE for a live entry whose dog has no registration number for the trial''s registry, by the predicate of public.entry_awaiting_registration_number() written inline (MYK9-3260: the function call per row was most of the view''s cost), and unmasked because it carries no registration data. is_show_exhibitor (MYK9-1369) is computed once per query from a materialized set of the caller''s exhibitor show ids, not once per entry; the access rule is unchanged. placement_tie and placement_tiebreak (MYK9-1473) are appended after it and masked exactly like final_placement (can_view_scores OR placement_visible), so the replica holds the coin-flip state wherever it holds the placement. The caller''s own role set (MYK9-1476) is an input to updated_at via private.entry_results_caller_access_epoch(), so a grant, revoke, deactivation, hard delete or expiry moves every row this caller reads. card_paid (MYK9-1637) is appended after it and masked by can_view_admin like the other payment columns: TRUE when a succeeded Stripe order paid for the entry and Stripe has not refunded it. check_in_pulled_by (MYK9-1757) is appended last and unmasked like check_in_status: who flagged a pull, stamped by the server. area5_time_seconds and element_time_seconds (MYK9-2068) are appended last and masked like area4_time_seconds (can_view_scores). is_finished (MYK9-2786) is appended last and unmasked: TRUE once the dog is scored or has a recorded absent, excused, disqualified or withdrawn result. It says only that the dog is done, like is_scored, never which outcome. It is the rule of private.entry_is_accounted() written inline (MYK9-3260). ring_entry_time, ring_exit_time, scoring_started_at and scoring_completed_at (MYK9-3440) are NULL until the class time release, like search_time_seconds, except for show staff (can_view_scores, stewards, ringside staff claims). left_before_acceptance (MYK9-3567) is appended last and masked by can_view_admin like withdrawal_reason_code: TRUE for a withdrawn or scratched entry nobody had accepted.';

create or replace function public.entry_queue_places_for_classes(p_class_ids uuid[])
returns table (entry_id uuid, place integer, claim_state text)
language plpgsql
stable
security definer
set search_path = ''
as $func$
#variable_conflict use_column
begin
  return query
  -- MYK9-3336: the class facts are read once per asked class, not once per waiting dog
  with cs as materialized (
    select c.id as class_id,
           c.status,
           c.ring_phase,
           coalesce(c.scores_on_paper, not s.uses_device_scoring, false) as on_paper,
           -- The quiet clock starts at the later of the last score / in-ring mark / phase
           -- change and the class's actual start. Never classes.updated_at: check-in and
           -- counter rollups bump it. NULL (neither exists) = not demonstrably quiet = live.
           greatest(ra.last_activity_at, c.actual_start_time) as last_activity,
           -- the held check's class and trial facts: a dog is held in this class only if it has a
           -- trial and is not a conformation puppy class, and then by this registry's number
           -- MYK9-3684: an ASCA trial never holds an entry for its number.
           (t.id is not null and btrim(coalesce(t.registry_id, '')) <> 'ASCA' and not (
             lower(coalesce(t.trial_type, '')) like '%conformation%'
             and lower(concat_ws(' ', c.name, c.element, c.level)) like '%puppy%'
           )) as needs_number,
           -- once per class, so the function itself (its SET clause costs a call, not a plan)
           public.normalize_registry_organization(
             coalesce(nullif(btrim(t.registry_id), ''), 'AKC')
           ) as registry
      from public.classes c
      left join public.trials t on t.id = c.trial_id
      left join public.shows s on s.id = t.show_id
      left join private.class_ring_activity ra on ra.class_id = c.id
     where c.id = any (p_class_ids)
  )
  select w.id as entry_id,
         w.place,
         case
           when cs.on_paper then 'paper'
           -- a break or briefing is routine: the place is not moving, the class has not gone quiet
           when cs.status = 'in_progress'
                and cs.ring_phase is distinct from 'break'
                and cs.ring_phase is distinct from 'briefing'
                and cs.last_activity < now() - private.ring_claim_stale_after() then 'stale'
           else 'live'
         end as claim_state
    from (
      select e.id,
             e.class_id,
             e.run_order,
             row_number() over (
               partition by e.class_id
               -- the shared run order (runOrder.ts compareRunOrder)
               order by coalesce(nullif(e.run_order, 0), a.armband_key) nulls last,
                        a.armband_key nulls last,
                        coalesce(btrim(e.armband), '') collate "und-x-icu",
                        e.id
             )::integer as place
        from public.entries e
        join cs on cs.class_id = e.class_id
        cross join lateral (
          -- private.run_order_armband_key, inline: its SET clause made it a call per row
          select substring(e.armband from '^\s*([0-9]{1,9})')::integer as armband_key
        ) a
       where e.class_id = any (p_class_ids)
         and e.deleted_at is null
         -- waiting to run: in line and not in the ring (the in-ring dog is not in
         -- the waiting queue, runQueue INTENT). Judged without the held verdict
         -- first; the registration lookup runs only for a dog that would wait
         -- (MYK9-2780). A CASE, not an AND, so the planner cannot reorder it.
         and case
               when private.run_order_line_state(
                      e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring,
                      false
                    ) = 'waiting'
               -- public.entry_awaiting_registration_number, inline: the lookup is a SQL
               -- SECURITY DEFINER function, planned and run afresh for every row. Its class and
               -- trial half is cs.needs_number and cs.registry, read once per class.
               then not (
                      e.dog_id is not null
                      and cs.needs_number
                      and not exists (
                        select 1
                          from public.dog_registrations r
                         where r.dog_id = e.dog_id
                           and btrim(coalesce(r.registration_number, '')) <> ''
                           -- public.normalize_registry_organization, inline (MYK9-3260):
                           -- its SET clause made it a call per registration row
                           and (case pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(r.organization, ''), '\(.*$', '')))
                              when '' then null
                              when 'AMERICAN KENNEL CLUB' then 'AKC'
                              when 'UNITED KENNEL CLUB' then 'UKC'
                              when 'AUSTRALIAN SHEPHERD CLUB OF AMERICA' then 'ASCA'
                              when 'CANADIAN KENNEL CLUB' then 'CKC'
                              when 'FEDERATION CYNOLOGIQUE INTERNATIONALE' then 'FCI'
                              else pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(r.organization, ''), '\(.*$', '')))
                            end)
                               = cs.registry
                      )
                    )
               else false
             end
    ) w
    join cs on cs.class_id = w.class_id
   -- a dog with no run order set has no place yet, though it holds a slot in the count
   where coalesce(w.run_order, 0) <> 0;
end;
$func$;

-- ACL restated, unchanged: internal only.
revoke all on function public.entry_queue_places_for_classes(uuid[]) from public;
revoke all on function public.entry_queue_places_for_classes(uuid[]) from anon;
revoke all on function public.entry_queue_places_for_classes(uuid[]) from authenticated;

-- A device keeps the old verdict until the entry row moves, so move the ASCA
-- entries that were held. Only updated_at changes (the same touch a
-- registration change makes), so the scoring guard passes it.
UPDATE public.entries e
   SET updated_at = now()
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
 WHERE c.id = e.class_id
   AND btrim(coalesce(t.registry_id, '')) = 'ASCA'
   AND e.deleted_at IS NULL
   AND e.dog_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1
       FROM public.dog_registrations r
      WHERE r.dog_id = e.dog_id
        AND btrim(coalesce(r.registration_number, '')) <> ''
        AND public.normalize_registry_organization(r.organization) = 'ASCA'
   );

COMMIT;
