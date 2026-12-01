-- =============================================================================
-- MYK9-2426: the "Results available" email sends by itself.
--
-- Plan: docs/plan-results-available-email.md ("Proposed shape", items 1 and 3). Owner
-- decisions: automatic, five quiet minutes after the show's last class is released, a
-- release undone inside the quiet minutes sends anyway, and the per-show switch is kept
-- only as an off switch.
--
-- MYK9-2076 queued the rows `ready` with auto_send = false, so they waited in Scheduled
-- emails for a secretary's Review and Send that nothing prompted. They move onto the
-- MYK9-2124 automatic queue: no new table, no new sender.
--
--   1. queue_results_available_for_show inserts auto_send = true and
--      due_at = now() + 5 minutes, the quiet minutes show_changed uses. Copied from its
--      only definition (20261117071900); the advisory lock, the switch, the any-row
--      guard, the "still waiting" rule, the recipients, the stored text and
--      ON CONFLICT DO NOTHING are unchanged. The unique index is not touched.
--   2. Cutover: every results_available row still `ready` or `failed` with
--      auto_send = false becomes automatic; a `failed` row comes back `ready`, and
--      due_at = greatest(due_at, now() + 5 minutes), so a show released just before the
--      cutover still gets its quiet minutes. Without this such a show is stranded: the
--      drain claims only `ready AND auto_send` rows, the panel has no Review for the step
--      any more, and the any-row guard queues no replacement. Rows already sent, skipped
--      or dismissed are untouched. The conversion is a function
--      (convert_manual_results_available_jobs) so the behavioural SQL test runs the same
--      statement the migration ran; it returns the number of rows it converted.
--   3. A browser still running the old panel must not touch an automatic job: its Review
--      could mark recipients `skipped` (a direct PostgREST update, not the edge
--      function) or save text the drain ignores. A BEFORE UPDATE trigger refuses any
--      update by an API role (authenticated, anon) to a row whose auto_send is true, with
--      "This email now sends by itself". The server's own writes (service_role, and
--      SECURITY DEFINER functions, which run as their owner) are unaffected. The send
--      action in send-lifecycle-email refuses the same way.
--
-- Rollout (plan § Testing phase): deploy send-lifecycle-email first (it has the
-- results_available branch), then the panel, then push this migration.
--
-- Rollback: restore queue_results_available_for_show from 20261117071900;
-- DROP TRIGGER trg_refuse_manual_change_to_auto_email_job ON public.show_lifecycle_email_jobs;
-- DROP FUNCTION public.refuse_manual_change_to_auto_email_job();
-- DROP FUNCTION public.convert_manual_results_available_jobs(). Converted rows stay
-- automatic (a sent email cannot be unsent).
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.queue_results_available_for_show(p_show_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_name text;
  v_step_id uuid;
BEGIN
  -- One decision at a time per show: two classes released in concurrent
  -- transactions must not each see the other as still waiting.
  PERFORM pg_advisory_xact_lock(hashtextextended('results_available:' || p_show_id::text, 0));

  -- The per-show switch.
  SELECT s.id INTO v_step_id
    FROM public.show_lifecycle_email_steps s
   WHERE s.show_id = p_show_id
     AND s.step_type = 'results_available'
     AND s.is_enabled;
  IF v_step_id IS NULL THEN
    RETURN;
  END IF;

  -- Already queued for this show (in any state): a later release sends nothing.
  IF EXISTS (
    SELECT 1 FROM public.show_lifecycle_email_jobs j
     WHERE j.show_id = p_show_id AND j.step_type = 'results_available'
  ) THEN
    RETURN;
  END IF;

  -- A class still waits: live, not cancelled, an expected dog, not released.
  IF EXISTS (
    SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
     WHERE t.show_id = p_show_id
       AND t.deleted_at IS NULL
       AND c.deleted_at IS NULL
       AND c.results_released_at IS NULL
       AND lower(btrim(coalesce(c.status, ''))) NOT IN ('cancelled', 'canceled')
       AND EXISTS (
         SELECT 1 FROM public.entries e
          WHERE e.class_id = c.id
            AND e.deleted_at IS NULL
            AND e.entry_status IN (
              'confirmed', 'accepted', 'scheduled', 'checked-in', 'at-gate',
              'in-ring', 'competing', 'completed', 'move-up-requested', 'move_up_requested'
            )
            AND e.check_in_status IS DISTINCT FROM 'pulled'
       )
  ) THEN
    RETURN;
  END IF;

  -- Something must have been released.
  IF NOT EXISTS (
    SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
     WHERE t.show_id = p_show_id
       AND t.deleted_at IS NULL
       AND c.deleted_at IS NULL
       AND c.results_released_at IS NOT NULL
  ) THEN
    RETURN;
  END IF;

  SELECT sh.name INTO v_show_name FROM public.shows sh WHERE sh.id = p_show_id;

  -- MYK9-2426: sent by the server itself after five quiet minutes (the drain renders the
  -- email at send time; the stored subject and body are kept for the record only).
  INSERT INTO public.show_lifecycle_email_jobs (
    show_id, step_id, step_type, status, recipient_scope, recipient_person_id,
    recipient_email, recipient_name, subject, body, idempotency_key, due_at, auto_send
  )
  SELECT
    p_show_id,
    v_step_id,
    'results_available',
    'ready',
    'show_recipient',
    p.id,
    btrim(p.email),
    nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
    'Results from ' || coalesce(v_show_name, 'the show') || ' are ready',
    'Hi ' || coalesce(nullif(btrim(p.first_name), ''), 'there') || E',\n\n'
      || 'Results from ' || coalesce(v_show_name, 'the show') || ' are ready.' || E'\n\n'
      || 'View your results: https://myk9show.com/exhibitor/entries?showId=' || p_show_id::text
      || E'\n\nPlease contact the show secretary with questions.',
    'show-lifecycle-email:' || p_show_id::text || ':results_available:person:' || p.id::text,
    now() + interval '5 minutes',
    true
  FROM public.people p
  WHERE nullif(btrim(coalesce(p.email, '')), '') IS NOT NULL
    AND p.deleted_at IS NULL
    AND p.id IN (
      -- The dog's owner and the entry's handler each get one (deduplicated per person):
      -- My Shows lists the entry for both.
      SELECT r.person_id
        FROM public.entries e
        JOIN public.dogs d ON d.id = e.dog_id
        JOIN public.classes c ON c.id = e.class_id
        JOIN public.trials t ON t.id = c.trial_id
        CROSS JOIN LATERAL (VALUES (d.owner_id), (e.handler_id)) AS r(person_id)
       WHERE e.show_id = p_show_id
         AND t.show_id = p_show_id
         AND t.deleted_at IS NULL
         AND c.deleted_at IS NULL
         AND lower(btrim(coalesce(c.status, ''))) NOT IN ('cancelled', 'canceled')
         AND e.deleted_at IS NULL
         AND e.entry_status IN (
           'confirmed', 'accepted', 'scheduled', 'checked-in', 'at-gate',
              'in-ring', 'competing', 'completed', 'move-up-requested', 'move_up_requested'
         )
         AND e.check_in_status IS DISTINCT FROM 'pulled'
         AND r.person_id IS NOT NULL
         AND d.deleted_at IS NULL
    )
  ON CONFLICT DO NOTHING;
END;
$$;

-- Unchanged decision (20261117071900): only the triggers, which run as the owner, call it.
REVOKE ALL ON FUNCTION public.queue_results_available_for_show(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The cutover. Returns how many rows became automatic.
CREATE OR REPLACE FUNCTION public.convert_manual_results_available_jobs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.show_lifecycle_email_jobs j
     SET auto_send = true,
         status = 'ready',
         due_at = greatest(j.due_at, now() + interval '5 minutes')
   WHERE j.step_type = 'results_available'
     AND j.status IN ('ready', 'failed')
     AND NOT j.auto_send;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.convert_manual_results_available_jobs() FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  v_converted integer;
BEGIN
  v_converted := public.convert_manual_results_available_jobs();
  RAISE NOTICE 'MYK9-2426: % results_available job(s) converted to automatic', v_converted;
END
$$;

-- An automatic job is the server's alone: an API role may not skip, edit or otherwise
-- change it. SECURITY INVOKER on purpose, so current_user is the caller's role.
CREATE OR REPLACE FUNCTION public.refuse_manual_change_to_auto_email_job()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF old.auto_send AND current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'This email now sends by itself'
      USING ERRCODE = 'P0001',
            HINT = 'MYK9-2426: automatic lifecycle emails are sent and recorded by the server only.';
  END IF;
  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.refuse_manual_change_to_auto_email_job() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_refuse_manual_change_to_auto_email_job ON public.show_lifecycle_email_jobs;
CREATE TRIGGER trg_refuse_manual_change_to_auto_email_job
  BEFORE UPDATE ON public.show_lifecycle_email_jobs
  FOR EACH ROW
  WHEN (old.auto_send)
  EXECUTE FUNCTION public.refuse_manual_change_to_auto_email_job();

COMMIT;
