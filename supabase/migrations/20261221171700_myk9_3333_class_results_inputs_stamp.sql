-- MYK9-3333: one score no longer re-syncs every entry of its class.
--
-- Every score runs refresh_class_scoring_state, which rewrites the class's progress rollup
-- (scored_count, status, is_scoring_finalized, actual_*), and update_classes_updated_at bumps
-- classes.updated_at for it. view_authenticated_entry_results takes each entry's updated_at as
-- GREATEST(entry, class, ...), so scoring ONE dog moved every entry of its class (40-66 rows),
-- and entry_results_delta / entry_results_changed_since, which mirror the view, returned and
-- flagged all of them for every syncing phone.
--
-- The view reads exactly five class columns: name, level, element, results_released_at (the
-- posted flag behind private.class_result_visibility) and trial_id (the trial joins). So:
--   1. classes.results_inputs_updated_at (nullable, no backfill): stamped now() by a BEFORE
--      UPDATE trigger only when one of those five columns changes. Any other update carries the
--      old value forward, or the old updated_at when it was never stamped, so NULL means "same as
--      updated_at" and every existing class behaves exactly as before until its first update.
--   2. The view, entry_results_changed_since and private.entry_results_delta_ids read
--      COALESCE(c.results_inputs_updated_at, c.updated_at) instead of c.updated_at. Every other
--      line is copied verbatim from the latest definitions (view: 20261219214700, probe:
--      20261214004700, delta ids and delta: 20261220071300). classes.updated_at itself is
--      untouched, so class replication is unchanged.
--   3. entry_results_delta returns '[]' at once when no entry moved and nothing is show-wide.
--   4. A judge assignment change decides who may see scores (is_assigned_judge), and its touch of the
--      class writes only updated_at, so touch_class_on_judge_assignment_change() now stamps the
--      results stamp too (restated verbatim from 20260914174500 plus that one column).
-- Placements written when a class completes are entry updates, so those rows still move.
--
-- No row is re-read by any replica when this applies (no updated_at changes). Rollback: re-apply
-- the four definitions named above; the column and trigger can stay or be dropped.

BEGIN;

ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS results_inputs_updated_at timestamptz;

COMMENT ON COLUMN public.classes.results_inputs_updated_at IS
  'MYK9-3333: when a class column the entry-results view reads (name, level, element, results_released_at, trial_id) last changed. NULL = never stamped; read as updated_at. Maintained by trg_classes_stamp_results_inputs; never written by hand.';

CREATE OR REPLACE FUNCTION private.classes_stamp_results_inputs()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- An explicit write of now() (the judge-assignment touch below) is kept. Any other value a
  -- client could write through the API is discarded, so no one can push the watermark ahead.
  IF NEW.results_inputs_updated_at IS NOT DISTINCT FROM now() THEN
    RETURN NEW;
  END IF;
  IF NEW.name IS DISTINCT FROM OLD.name
     OR NEW.level IS DISTINCT FROM OLD.level
     OR NEW.element IS DISTINCT FROM OLD.element
     OR NEW.results_released_at IS DISTINCT FROM OLD.results_released_at
     OR NEW.trial_id IS DISTINCT FROM OLD.trial_id
  THEN
    NEW.results_inputs_updated_at := now();
  ELSE
    NEW.results_inputs_updated_at := COALESCE(OLD.results_inputs_updated_at, OLD.updated_at);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.classes_stamp_results_inputs() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.classes_stamp_results_inputs() FROM anon;
REVOKE ALL ON FUNCTION private.classes_stamp_results_inputs() FROM authenticated;

CREATE OR REPLACE FUNCTION public.touch_class_on_judge_assignment_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old_class_id uuid;
  v_new_class_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new_class_id := NEW.class_id;
  ELSIF TG_OP = 'DELETE' THEN
    v_old_class_id := OLD.class_id;
  ELSE
    v_new_class_id := NEW.class_id;
    v_old_class_id := OLD.class_id;
  END IF;

  -- Both ids, so MOVING an assignment between classes refreshes the class it left as well as
  -- the one it joined. A show-level assignment carries class_id IS NULL and touches nothing.
  UPDATE public.classes c
  -- MYK9-3333: the assignment decides who may see scores, an input of the entry-results view, so
  -- it also moves the results stamp (an update that changes only updated_at would not).
  SET updated_at = now(), results_inputs_updated_at = now()
  WHERE c.id IN (
    SELECT class_id
    FROM unnest(ARRAY[v_old_class_id, v_new_class_id]) AS class_id
    WHERE class_id IS NOT NULL
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.touch_class_on_judge_assignment_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_class_on_judge_assignment_change() FROM anon;
REVOKE ALL ON FUNCTION public.touch_class_on_judge_assignment_change() FROM authenticated;

DROP TRIGGER IF EXISTS trg_classes_stamp_results_inputs ON public.classes;
CREATE TRIGGER trg_classes_stamp_results_inputs
  BEFORE UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION private.classes_stamp_results_inputs();

-- A new class never carries a client-written stamp: NULL reads as updated_at.
CREATE OR REPLACE FUNCTION private.classes_clear_results_inputs_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.results_inputs_updated_at := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.classes_clear_results_inputs_on_insert() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.classes_clear_results_inputs_on_insert() FROM anon;
REVOKE ALL ON FUNCTION private.classes_clear_results_inputs_on_insert() FROM authenticated;

DROP TRIGGER IF EXISTS trg_classes_clear_results_inputs_insert ON public.classes;
CREATE TRIGGER trg_classes_clear_results_inputs_insert
  BEFORE INSERT ON public.classes
  FOR EACH ROW EXECUTE FUNCTION private.classes_clear_results_inputs_on_insert();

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
  e.ring_entry_time,
  e.ring_exit_time,
  e.scoring_started_at,
  e.scoring_completed_at,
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
    AND EXISTS (
      SELECT 1
        FROM public.classes held_c
        JOIN public.trials held_t ON held_t.id = held_c.trial_id
       WHERE held_c.id = e.class_id
         AND NOT (
           lower(coalesce(held_t.trial_type, '')) LIKE '%conformation%'
           AND lower(concat_ws(' ', held_c.name, held_c.element, held_c.level)) LIKE '%puppy%'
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
                  = (CASE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(coalesce(nullif(btrim(held_t.registry_id), ''), 'AKC'), ''), '\(.*$', '')))
                      WHEN '' THEN NULL
                      WHEN 'AMERICAN KENNEL CLUB' THEN 'AKC'
                      WHEN 'UNITED KENNEL CLUB' THEN 'UKC'
                      WHEN 'AUSTRALIAN SHEPHERD CLUB OF AMERICA' THEN 'ASCA'
                      WHEN 'CANADIAN KENNEL CLUB' THEN 'CKC'
                      WHEN 'FEDERATION CYNOLOGIQUE INTERNATIONALE' THEN 'FCI'
                      ELSE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(coalesce(nullif(btrim(held_t.registry_id), ''), 'AKC'), ''), '\(.*$', '')))
                    END)
         )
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
  ) AS is_finished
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
    (
      ctx.person_id = e.handler_id
      OR EXISTS (
        SELECT 1
        FROM public.dogs owned_dog
        WHERE owned_dog.id = e.dog_id
          AND owned_dog.owner_id = ctx.person_id
      )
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
  '(MYK9-126). moved_from_entry_id (MYK9-639) is unmasked: it is structural provenance, like class_id. registration_confirmation_number (MYK9-659) is appended after it and is NOT a sibling of payment_reference: it is a cross-table column from public.enrollments, reached by an owner-run LEFT JOIN that evaluates no enrollments policy, so can_view_admin is its ONLY guard -- a different predicate from enrollments_select, which matches the enrollment''s own handler_id. That is deliberate: the order reference belongs to whoever the ENTRY belongs to, so the entry''s handler or the dog''s owner sees the reference of the order their entry is on, even when another person placed it, and both client read paths apply that one rule. MYK9-969 results privacy: an entry''s results are public only when the show is not private (show_visibility_settings.results_private) and every tied person (dog owner, co-owner, handler) has exhibitor_profiles.results_public; otherwise every result column is NULL for a caller who is neither show staff nor a tied person, and results_private says so. Staff paths (can_view_scores, stewards, ringside staff claims) are unaffected. The view remains security_invoker = false. awaiting_registration_number (MYK9-1162) is appended last: TRUE for a live entry whose dog has no registration number for the trial''s registry, by the predicate of public.entry_awaiting_registration_number() written inline (MYK9-3260: the function call per row was most of the view''s cost), and unmasked because it carries no registration data. is_show_exhibitor (MYK9-1369) is computed once per query from a materialized set of the caller''s exhibitor show ids, not once per entry; the access rule is unchanged. placement_tie and placement_tiebreak (MYK9-1473) are appended after it and masked exactly like final_placement (can_view_scores OR placement_visible), so the replica holds the coin-flip state wherever it holds the placement. The caller''s own role set (MYK9-1476) is an input to updated_at via private.entry_results_caller_access_epoch(), so a grant, revoke, deactivation, hard delete or expiry moves every row this caller reads. card_paid (MYK9-1637) is appended after it and masked by can_view_admin like the other payment columns: TRUE when a succeeded Stripe order paid for the entry and Stripe has not refunded it. check_in_pulled_by (MYK9-1757) is appended last and unmasked like check_in_status: who flagged a pull, stamped by the server. area5_time_seconds and element_time_seconds (MYK9-2068) are appended last and masked like area4_time_seconds (can_view_scores). is_finished (MYK9-2786) is appended last and unmasked: TRUE once the dog is scored or has a recorded absent, excused, disqualified or withdrawn result. It says only that the dog is done, like is_scored, never which outcome. It is the rule of private.entry_is_accounted() written inline (MYK9-3260).';

CREATE OR REPLACE FUNCTION public.entry_results_changed_since(
  p_show_id uuid,
  p_since timestamptz,
  OUT changed boolean,
  OUT server_now timestamptz,
  OUT caller_has_access boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  ctx record;
  v_club_id uuid;
  v_found boolean;
  v_authorized boolean;
  -- Millisecond resolution, rounded UP: a JS client carries watermarks as
  -- epoch milliseconds, so the row that set the watermark (microseconds
  -- truncated away) would otherwise sit above it forever and the answer would
  -- never be FALSE. A row in the SAME millisecond but committed after the
  -- caller's settled read needs a commit lag beyond the client's buffer.
  v_since timestamptz;
  -- MYK9-3031: the people whose own row, or whose linked exhibitor profile, moved after v_since.
  v_moved_people uuid[];
BEGIN
  -- Always filled in, for every caller: it names only the server's clock.
  server_now := now();
  -- Unknown never purges: every early return below reads TRUE.
  caller_has_access := true;

  IF p_show_id IS NULL OR p_since IS NULL THEN
    changed := true;
    RETURN;
  END IF;

  v_since := date_trunc('milliseconds', p_since) + interval '1 millisecond';

  SELECT * INTO ctx FROM private.entry_results_caller_context();

  SELECT s.club_id, true INTO v_club_id, v_found
  FROM public.shows s
  WHERE s.id = p_show_id;
  IF v_found IS NOT TRUE THEN
    changed := true;
    RETURN;
  END IF;

  -- Mirrors the view's access lateral: can_manage, is_show_steward and the
  -- ringside passcode claim need no entry row; the rest are per-entry.
  v_authorized := COALESCE(
    ctx.is_site_admin
    OR v_club_id = ANY(ctx.managed_club_ids)
    OR p_show_id = ANY(ctx.managed_show_ids)
    OR p_show_id = ANY(ctx.steward_show_ids)
    OR v_club_id = ANY(ctx.steward_club_ids)
    OR (
      ctx.claim_kind = 'ringside_passcode'
      AND ctx.claim_show_id = p_show_id::text
      AND ctx.claim_generation_current
      AND ctx.claim_role IN ('judge', 'steward', 'admin')
    ),
    false
  );

  IF NOT v_authorized AND ctx.assigned_class_ids IS NOT NULL THEN
    -- is_assigned_judge: a live entry of this show in an assigned class (a
    -- soft-deleted one is admitted only to its own people, handled below).
    v_authorized := EXISTS (
      SELECT 1
      FROM public.entries e
      WHERE e.show_id = p_show_id
        AND e.deleted_at IS NULL
        AND e.class_id = ANY(ctx.assigned_class_ids)
    );
  END IF;

  IF NOT v_authorized AND ctx.person_id IS NOT NULL THEN
    -- is_own_entry (any deleted/withdrawn state) or is_show_exhibitor (live,
    -- not withdrawn/scratched, as handler, owner or co-owner).
    v_authorized := EXISTS (
      SELECT 1
      FROM public.entries e
      LEFT JOIN public.dogs od ON od.id = e.dog_id
      WHERE e.show_id = p_show_id
        AND (
          e.handler_id = ctx.person_id
          OR od.owner_id = ctx.person_id
          OR (
            e.deleted_at IS NULL
            AND e.entry_status NOT IN ('withdrawn', 'scratched')
            AND od.co_owner_id = ctx.person_id
          )
        )
    );
  END IF;

  IF NOT v_authorized THEN
    changed := true;
    -- Definitely no access only for a signed-in caller; no auth.uid() is doubt.
    caller_has_access := auth.uid() IS NULL;
    RETURN;
  END IF;

  changed :=
    -- e
    EXISTS (
      SELECT 1 FROM public.entries e
      WHERE e.show_id = p_show_id AND e.updated_at >= v_since
    )
    -- sh
    OR EXISTS (
      SELECT 1 FROM public.shows s
      WHERE s.id = p_show_id AND s.updated_at >= v_since
    )
    -- show_vis
    OR EXISTS (
      SELECT 1 FROM public.show_visibility_settings sv
      WHERE sv.show_id = p_show_id AND sv.updated_at >= v_since
    )
    -- epoch
    OR EXISTS (
      SELECT 1 FROM private.results_privacy_epoch ep
      WHERE ep.updated_at >= v_since
    )
    -- caller access epoch (MYK9-1476): this caller's own role set changed
    OR COALESCE((SELECT private.entry_results_caller_access_epoch()) >= v_since, false)
    -- c
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      WHERE e.show_id = p_show_id AND COALESCE(c.results_inputs_updated_at, c.updated_at) >= v_since
    )
    -- held_trial
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trials t ON t.id = c.trial_id
      WHERE e.show_id = p_show_id AND t.updated_at >= v_since
    )
    -- trial_vis
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trial_visibility_overrides tv ON tv.trial_id = c.trial_id
      WHERE e.show_id = p_show_id AND tv.updated_at >= v_since
    )
    -- class_vis
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.class_visibility_overrides cv ON cv.class_id = e.class_id
      WHERE e.show_id = p_show_id AND cv.updated_at >= v_since
    )
    -- d
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
      WHERE e.show_id = p_show_id AND d.updated_at >= v_since
    );

  -- Cheaper arms first: an active show answers TRUE above without ever building the platform-wide
  -- people set below (Codex review, round 1).
  IF changed THEN
    RETURN;
  END IF;

  SELECT COALESCE(array_agg(m.id), '{}'::uuid[]) INTO v_moved_people
  FROM (
    SELECT p.id FROM public.people p WHERE p.updated_at >= v_since
    UNION
    SELECT tp.id
    FROM public.exhibitor_profiles tep
    JOIN public.people tp ON tp.auth_user_id = tep.auth_user_id
    WHERE tep.updated_at >= v_since
  ) AS m;

  changed :=
    FALSE
    -- consent (MYK9-3031): drive from the people who moved, not from every entry of the show.
    -- v_moved_people is empty almost always, so this costs nothing then; otherwise it probes
    -- entries.handler_id and the dogs' owner / co-owner for those ids only. Same set as before:
    -- the dog's owner, co-owner and the entry's handler, by people.updated_at or by the
    -- exhibitor_profiles row reached through people.auth_user_id.
    OR (
      cardinality(v_moved_people) > 0
      AND (
        EXISTS (
          SELECT 1 FROM public.entries e
          WHERE e.show_id = p_show_id AND e.handler_id = ANY (v_moved_people)
        )
        OR EXISTS (
          SELECT 1
          FROM public.entries e
          JOIN public.dogs d ON d.id = e.dog_id
          WHERE e.show_id = p_show_id
            AND (d.owner_id = ANY (v_moved_people) OR d.co_owner_id = ANY (v_moved_people))
        )
      )
    );
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION private.entry_results_delta_ids(p_show_id uuid, p_since timestamptz)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_since timestamptz := COALESCE(p_since, '-infinity'::timestamptz);
  v_wide boolean;
  v_moved_people uuid[];
  v_ids uuid[];
BEGIN
  -- Inputs that move EVERY row of the show (or of this caller): no id restriction can narrow them.
  v_wide :=
    EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.updated_at > v_since)
    OR EXISTS (
      SELECT 1 FROM public.show_visibility_settings sv
      WHERE sv.show_id = p_show_id AND sv.updated_at > v_since
    )
    OR EXISTS (SELECT 1 FROM private.results_privacy_epoch ep WHERE ep.updated_at > v_since)
    OR COALESCE((SELECT private.entry_results_caller_access_epoch()) > v_since, false);

  IF NOT v_wide THEN
    -- The people whose own row, or whose linked exhibitor profile, moved (usually none).
    SELECT COALESCE(array_agg(m.id), '{}'::uuid[]) INTO v_moved_people
    FROM (
      SELECT p.id FROM public.people p WHERE p.updated_at > v_since
      UNION
      SELECT tp.id
      FROM public.exhibitor_profiles tep
      JOIN public.people tp ON tp.auth_user_id = tep.auth_user_id
      WHERE tep.updated_at > v_since
    ) AS m;

    -- A flood of moved people (a bulk import) is cheaper read the old way than probed id by id.
    IF cardinality(v_moved_people) > 500 THEN
      v_wide := true;
    END IF;
  END IF;

  IF NOT v_wide THEN
    SELECT COALESCE(array_agg(c.id), '{}'::uuid[]) INTO v_ids
    FROM (
      -- e: the entry's own row
      SELECT e.id FROM public.entries e
      WHERE e.show_id = p_show_id AND e.updated_at > v_since
      UNION
      -- c: the entry's class
      SELECT e.id FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      WHERE e.show_id = p_show_id AND COALESCE(c.results_inputs_updated_at, c.updated_at) > v_since
      UNION
      -- held_trial: the class's trial
      SELECT e.id FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trials t ON t.id = c.trial_id
      WHERE e.show_id = p_show_id AND t.updated_at > v_since
      UNION
      -- trial_vis: the class's trial override
      SELECT e.id FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trial_visibility_overrides tv ON tv.trial_id = c.trial_id
      WHERE e.show_id = p_show_id AND tv.updated_at > v_since
      UNION
      -- class_vis: the entry's class override
      SELECT e.id FROM public.entries e
      JOIN public.class_visibility_overrides cv ON cv.class_id = e.class_id
      WHERE e.show_id = p_show_id AND cv.updated_at > v_since
      UNION
      -- d: the entry's dog
      SELECT e.id FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
      WHERE e.show_id = p_show_id AND d.updated_at > v_since
      UNION
      -- consent: the entry's handler moved
      SELECT e.id FROM public.entries e
      WHERE cardinality(v_moved_people) > 0
        AND e.show_id = p_show_id AND e.handler_id = ANY (v_moved_people)
      UNION
      -- consent: the entry's dog owner or co-owner moved
      SELECT e.id FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
      WHERE cardinality(v_moved_people) > 0
        AND e.show_id = p_show_id
        AND (d.owner_id = ANY (v_moved_people) OR d.co_owner_id = ANY (v_moved_people))
    ) AS c;
  END IF;

  IF v_wide THEN
    RETURN NULL;
  END IF;
  RETURN v_ids;
END;
$$;

REVOKE ALL ON FUNCTION private.entry_results_delta_ids(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.entry_results_delta_ids(uuid, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION private.entry_results_delta_ids(uuid, timestamptz) FROM authenticated;

CREATE OR REPLACE FUNCTION public.entry_results_delta(
  p_show_id uuid,
  p_since timestamptz,
  p_after_updated_at timestamptz DEFAULT NULL,
  p_after_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 1000
)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
-- A generic plan, planned once per connection: the replication view is large, and planning it
-- afresh for every call cost more (about 12 ms) than reading the handful of rows it now returns.
-- The id set is the only parameter that changes shape, and the generic plan uses the entries
-- primary key for it.
SET plan_cache_mode = force_generic_plan
AS $$
DECLARE
  v_since timestamptz;
  v_limit integer;
  v_wide boolean;
  v_ids uuid[];
  v_result json;
BEGIN
  IF p_show_id IS NULL THEN
    RETURN '[]'::json;
  END IF;

  v_since := COALESCE(p_since, '-infinity'::timestamptz);
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 1000);

  v_ids := private.entry_results_delta_ids(p_show_id, v_since);
  v_wide := v_ids IS NULL;

  -- MYK9-3333: nothing moved and nothing is show-wide: no row can qualify, so skip the view read
  -- (it builds caller_context and exhibitor_shows just to return no rows).
  IF NOT v_wide AND cardinality(v_ids) = 0 THEN
    RETURN '[]'::json;
  END IF;

  IF p_after_updated_at IS NULL OR p_after_id IS NULL THEN
    IF v_wide THEN
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id AND v.updated_at > v_since
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    ELSE
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id AND v.id = ANY (v_ids) AND v.updated_at > v_since
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    END IF;
  ELSE
    IF v_wide THEN
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id
          AND (v.updated_at > p_after_updated_at
               OR (v.updated_at = p_after_updated_at AND v.id > p_after_id))
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    ELSE
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id AND v.id = ANY (v_ids)
          AND (v.updated_at > p_after_updated_at
               OR (v.updated_at = p_after_updated_at AND v.id > p_after_id))
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    END IF;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) TO authenticated;

COMMENT ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) IS
  'MYK9-3264: the replication results view''s incremental page (updated_at > p_since, keyset (updated_at, id)) as a json array of view rows, built only for the entries a cheap id set says moved. Exactly the rows view_authenticated_entry_results_replication returns for the caller; the id set is never returned. A show-wide input (show, visibility settings, privacy epoch, the caller''s access epoch) or a flood of moved people drops the id restriction.';

NOTIFY pgrst, 'reload schema';

COMMIT;
