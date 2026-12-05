-- MYK9-2347: an edit that arrives while its email is going out queues a new email.
--
-- show_changed and judge_changed merged a new edit into the person's waiting job even while
-- the drain was sending it, so the send finished, marked the job sent, and the newer change was
-- never mailed. entry_changed and pulled_out already left a leased job alone, but
-- claimed_until meant two things: a live lease while a send runs, and (expired or not) a ready
-- job waiting out its retry delay after a refused send. A retrying job therefore fell out of
-- every lease-guarded index, and each producer needed its own expired-lease special case.
--
-- One rule now (the owner's option 2, 2026-12-05): on a ready job, claimed_until is only ever a
-- live lease.
--   1. A refused send no longer keeps claimed_until. release_refused_auto_email_job clears the
--      lease and puts the retry delay in the new retry_at column. due_at stays as it was: the
--      drain counts refusals since due_at, and a delay there would reset the count every retry.
--   2. claim_due_auto_email_jobs also waits for retry_at, and clears it on claim.
--   3. show_changed and judge_changed join entry_changed and pulled_out: their one-waiting-job
--      indexes cover only unleased jobs, so an edit during a send becomes a job of its own.
--   4. When the refused job comes back and a newer job for the same person already waits (an
--      edit that arrived during the send), the newer job takes over the older one's changes and
--      the older one is skipped: one email, with every change, and no unique-index collision.
--   5. queue_substitute_judge_emails names the new judge_changed index predicate (its ON
--      CONFLICT must match it), so a person whose email is going out gets a job of their own.
--
-- Deploy order: this migration first, then send-lifecycle-email (it calls the release RPC). The
-- sender deployed today keeps working on this schema: its release still writes a future
-- claimed_until, which the claim honours as before.
--
-- Copied from the latest definitions: claim_due_auto_email_jobs and
-- queue_show_changed_email_for_show (20261117094700), queue_judge_changed_email_for_class
-- (20261117191300), queue_substitute_judge_emails (20261119043500).

BEGIN;

-- 1. The retry delay gets its own column. Writable by service_role alone: authenticated holds
-- column-level UPDATE on named columns only (MYK9-1254), and this one is not among them.
ALTER TABLE public.show_lifecycle_email_jobs
  ADD COLUMN retry_at timestamptz;

COMMENT ON COLUMN public.show_lifecycle_email_jobs.retry_at IS
  'MYK9-2347: an automatic job refused by the provider is not claimed again before this time. '
  'claimed_until on a ready job is only ever a live lease.';

-- 2. The claim.
CREATE OR REPLACE FUNCTION public.claim_due_auto_email_jobs(
  p_limit integer,
  p_lease_until timestamptz
)
RETURNS TABLE (
  job_id uuid,
  attempt_id uuid,
  show_id uuid,
  step_type text,
  recipient_person_id uuid,
  recipient_email text,
  recipient_name text,
  idempotency_key text,
  due_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due AS (
    SELECT j.id
      FROM public.show_lifecycle_email_jobs j
     WHERE j.status = 'ready'
       AND j.auto_send
       AND j.due_at <= now()
       AND (j.retry_at IS NULL OR j.retry_at <= now())
       -- An expired lease is a send that died (the lease outlasts the function's wall clock).
       AND (j.claimed_until IS NULL OR j.claimed_until <= now())
     ORDER BY j.due_at
     LIMIT greatest(coalesce(p_limit, 0), 0)
       FOR UPDATE SKIP LOCKED
  )
  UPDATE public.show_lifecycle_email_jobs j
     SET attempt_id = gen_random_uuid(),
         claimed_until = p_lease_until,
         retry_at = NULL
    FROM due
   WHERE j.id = due.id
     AND p_lease_until > now()
  RETURNING j.id, j.attempt_id, j.show_id, j.step_type, j.recipient_person_id,
            j.recipient_email, j.recipient_name, j.idempotency_key, j.due_at;
$$;
REVOKE ALL ON FUNCTION public.claim_due_auto_email_jobs(integer, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_auto_email_jobs(integer, timestamptz)
  TO service_role;

-- 3. The release after a refused send. Compare-and-set on attempt_id, like the sender's other
-- writes: an abandoned attempt finishing late changes nothing ('stale').
--   'released'   the job waits until p_retry_at, then the claim takes it again
--   'superseded' a newer job for the same person was waiting: it took this job's changes and
--                this job is skipped
CREATE OR REPLACE FUNCTION public.release_refused_auto_email_job(
  p_job_id uuid,
  p_attempt_id uuid,
  p_retry_at timestamptz
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job public.show_lifecycle_email_jobs%ROWTYPE;
  v_newer uuid;
BEGIN
  SELECT * INTO v_job
    FROM public.show_lifecycle_email_jobs j
   WHERE j.id = p_job_id
     AND j.attempt_id = p_attempt_id
     AND j.status = 'ready'
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'stale';
  END IF;

  LOOP
    -- The steps whose producers keep one unleased waiting job per person (their partial unique
    -- indexes): entry_changed, pulled_out, show_changed, judge_changed.
    v_newer := NULL;
    IF v_job.step_type IN ('show_changed', 'judge_changed', 'entry_changed', 'pulled_out')
       AND v_job.recipient_person_id IS NOT NULL THEN
      SELECT n.id INTO v_newer
        FROM public.show_lifecycle_email_jobs n
       WHERE n.show_id = v_job.show_id
         AND n.step_type = v_job.step_type
         AND n.recipient_person_id = v_job.recipient_person_id
         AND n.id <> v_job.id
         AND n.status IN ('held', 'ready')
         AND n.claimed_until IS NULL
       LIMIT 1
         FOR UPDATE;
    END IF;

    IF v_newer IS NOT NULL THEN
      -- The older job's changes come first: its "from" values are the ones before the first
      -- edit (entry_changes keeps the first "from" of each field; on judge_changes the existing,
      -- older, value wins).
      UPDATE public.show_lifecycle_email_jobs n
         SET entry_changes = v_job.entry_changes || n.entry_changes,
             judge_changes = n.judge_changes || v_job.judge_changes
       WHERE n.id = v_newer;
      UPDATE public.show_lifecycle_email_jobs j
         SET status = 'skipped',
             skipped_at = now(),
             attempt_id = NULL,
             claimed_until = NULL,
             retry_at = NULL
       WHERE j.id = v_job.id;
      RETURN 'superseded';
    END IF;

    BEGIN
      UPDATE public.show_lifecycle_email_jobs j
         SET attempt_id = NULL,
             claimed_until = NULL,
             retry_at = p_retry_at
       WHERE j.id = v_job.id;
      RETURN 'released';
    EXCEPTION WHEN unique_violation THEN
      -- A producer queued a newer job after the look above: merge into it instead.
      NULL;
    END;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.release_refused_auto_email_job(uuid, uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_refused_auto_email_job(uuid, uuid, timestamptz)
  TO service_role;

-- 4. show_changed and judge_changed keep one UNLEASED waiting job per person. The new
-- predicates are narrower than the old ones, so building them cannot fail on existing rows.
DROP INDEX IF EXISTS public.show_lifecycle_email_jobs_one_ready_show_changed;
CREATE UNIQUE INDEX show_lifecycle_email_jobs_one_ready_show_changed
  ON public.show_lifecycle_email_jobs (show_id, recipient_person_id)
  WHERE step_type = 'show_changed' AND status = 'ready' AND claimed_until IS NULL
    AND recipient_person_id IS NOT NULL;

DROP INDEX IF EXISTS public.show_lifecycle_email_jobs_one_ready_judge_changed;
CREATE UNIQUE INDEX show_lifecycle_email_jobs_one_ready_judge_changed
  ON public.show_lifecycle_email_jobs (show_id, recipient_person_id)
  WHERE step_type = 'judge_changed' AND status = 'ready' AND claimed_until IS NULL
    AND recipient_person_id IS NOT NULL;

-- 5. The producers, with the lease-guarded conflict targets.
CREATE OR REPLACE FUNCTION public.queue_show_changed_email_for_show(p_show_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_name text;
  v_status text;
  v_step_id uuid;
BEGIN
  SELECT sh.name, sh.status INTO v_show_name, v_status
    FROM public.shows sh
   WHERE sh.id = p_show_id
     AND sh.deleted_at IS NULL;

  -- Only a published show: a draft is still being set up, and a finished or cancelled
  -- show has nothing left to tell exhibitors.
  IF v_status IS NULL OR v_status NOT IN ('published', 'upcoming', 'in_progress') THEN
    RETURN;
  END IF;

  -- The per-show switch.
  SELECT s.id INTO v_step_id
    FROM public.show_lifecycle_email_steps s
   WHERE s.show_id = p_show_id
     AND s.step_type = 'show_changed'
     AND s.is_enabled;
  IF v_step_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.show_lifecycle_email_jobs AS j (
    show_id, step_id, step_type, status, recipient_scope, recipient_person_id,
    recipient_email, recipient_name, subject, idempotency_key, due_at, auto_send
  )
  SELECT
    p_show_id,
    v_step_id,
    'show_changed',
    'ready',
    'show_recipient',
    p.id,
    btrim(p.email),
    nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
    'Update to ' || coalesce(v_show_name, 'your show'),
    -- A job is one email; a change after it went out is a new job, so a new key.
    'show-lifecycle-email:' || p_show_id::text || ':show_changed:person:' || p.id::text
      || ':' || gen_random_uuid()::text,
    now() + interval '5 minutes',
    true
  FROM public.people p
  WHERE nullif(btrim(coalesce(p.email, '')), '') IS NOT NULL
    AND p.deleted_at IS NULL
    AND p.id IN (SELECT ids.person_id FROM public.show_live_entry_person_ids(p_show_id) AS ids(person_id))
  -- Another edit in the same sitting: the one waiting job stays and waits again. A job the
  -- drain has claimed is not in the index (MYK9-2347): its email is going out with the old
  -- details, so the new edit becomes a job of its own.
  ON CONFLICT (show_id, recipient_person_id)
    WHERE step_type = 'show_changed' AND status = 'ready' AND claimed_until IS NULL
      AND recipient_person_id IS NOT NULL
  DO UPDATE SET
    due_at = now() + interval '5 minutes',
    recipient_email = excluded.recipient_email,
    recipient_name = excluded.recipient_name
  -- The conflict is found through the index, but the row is re-read after its lock: if the
  -- drain claimed it in that instant, leave the job it is sending alone.
  WHERE j.claimed_until IS NULL AND j.status = 'ready';
END;
$$;
REVOKE ALL ON FUNCTION public.queue_show_changed_email_for_show(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.queue_judge_changed_email_for_class(
  p_class_id uuid,
  p_from_person_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_show_name text;
  v_status text;
  v_step_id uuid;
BEGIN
  SELECT sh.id, sh.name, sh.status INTO v_show_id, v_show_name, v_status
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
    JOIN public.shows sh ON sh.id = t.show_id AND sh.deleted_at IS NULL
   WHERE c.id = p_class_id
     AND c.deleted_at IS NULL;

  -- A class or show that is gone (a cascade delete) has nothing to tell anyone.
  IF v_show_id IS NULL THEN
    RETURN;
  END IF;

  -- Only a published show: a draft is still being set up.
  IF v_status IS NULL OR v_status NOT IN ('published', 'upcoming', 'in_progress') THEN
    RETURN;
  END IF;

  -- The per-show switch.
  SELECT s.id INTO v_step_id
    FROM public.show_lifecycle_email_steps s
   WHERE s.show_id = v_show_id
     AND s.step_type = 'judge_changed'
     AND s.is_enabled;
  IF v_step_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.show_lifecycle_email_jobs AS j (
    show_id, step_id, step_type, status, recipient_scope, recipient_person_id,
    recipient_email, recipient_name, subject, idempotency_key, due_at, auto_send,
    judge_changes
  )
  SELECT
    v_show_id,
    v_step_id,
    'judge_changed',
    'ready',
    'show_recipient',
    p.id,
    btrim(p.email),
    nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
    'Judge change for ' || coalesce(v_show_name, 'your show'),
    -- A job is one email; a change after it went out is a new job, so a new key.
    'show-lifecycle-email:' || v_show_id::text || ':judge_changed:person:' || p.id::text
      || ':' || gen_random_uuid()::text,
    now() + interval '5 minutes',
    true,
    jsonb_build_object(p_class_id::text, p_from_person_id::text)
  FROM public.people p
  WHERE nullif(btrim(coalesce(p.email, '')), '') IS NOT NULL
    AND p.deleted_at IS NULL
    AND p.id IN (
      SELECT pairs.person_id
        FROM public.live_entry_person_class_pairs(v_show_id) AS pairs
       WHERE pairs.class_id = p_class_id
    )
  -- Another edit in the same sitting: the one waiting job stays, waits again and adds the
  -- class. The existing value wins on a class already there, so "was" stays the judge
  -- before the FIRST change. A job the drain has claimed is not in the index (MYK9-2347): it
  -- plans its email from judge_changes at claim time, so the new edit becomes a job of its own.
  ON CONFLICT (show_id, recipient_person_id)
    WHERE step_type = 'judge_changed' AND status = 'ready' AND claimed_until IS NULL
      AND recipient_person_id IS NOT NULL
  DO UPDATE SET
    due_at = now() + interval '5 minutes',
    recipient_email = excluded.recipient_email,
    recipient_name = excluded.recipient_name,
    judge_changes = excluded.judge_changes || j.judge_changes
  -- The conflict is found through the index, but the row is re-read after its lock: if the
  -- drain claimed it in that instant, leave the job it is sending alone.
  WHERE j.claimed_until IS NULL AND j.status = 'ready';
END;
$$;
REVOKE ALL ON FUNCTION public.queue_judge_changed_email_for_class(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- 6. The substitute tap names the new judge_changed predicate.
CREATE OR REPLACE FUNCTION public.queue_substitute_judge_emails(p_class_id uuid, p_judge_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid := public.substitute_judge_email_show(p_class_id);
  v_target uuid;
  v_show_name text;
  v_step_id uuid;
  v_from uuid;
  v_wanted integer;
  v_count integer;
BEGIN
  -- A double tap waits here; the second finds the offer already resolved.
  PERFORM pg_advisory_xact_lock(hashtextextended('queue_substitute_judge_emails:' || p_class_id::text, 0));

  -- Already sent or dismissed for this very judge (a second tap, a second secretary): nothing to do.
  IF EXISTS (
    SELECT 1
      FROM public.class_judge_departures d
      JOIN public.judge_assignments ja ON ja.class_id = d.class_id AND ja.status = 'confirmed'
                                       AND ja.person_id = p_judge_id
     WHERE d.class_id = p_class_id AND d.resolved_judge_id = p_judge_id
  ) THEN
    RETURN 0;
  END IF;

  v_target := public.substitute_judge_email_target(p_class_id, v_show_id);
  IF v_target IS NULL OR v_target IS DISTINCT FROM p_judge_id THEN
    -- Nothing to send, or the class has another judge than the one on the secretary's screen.
    RAISE EXCEPTION 'The judge for this class changed. Check again.' USING ERRCODE = 'P0001';
  END IF;

  IF public.substitute_judge_email_one_step(p_class_id) THEN
    -- The automatic notice already told everyone "was A, now B".
    UPDATE public.class_judge_departures SET resolved_judge_id = p_judge_id WHERE class_id = p_class_id;
    RETURN 0;
  END IF;

  SELECT sh.name, s.id INTO v_show_name, v_step_id
    FROM public.shows sh
    JOIN public.show_lifecycle_email_steps s
      ON s.show_id = sh.id AND s.step_type = 'judge_changed' AND s.is_enabled
   WHERE sh.id = v_show_id;
  SELECT d.left_person_id INTO v_from FROM public.class_judge_departures d WHERE d.class_id = p_class_id;

  SELECT count(*) INTO v_wanted FROM public.substitute_judge_email_recipients(p_class_id, v_show_id);
  IF v_wanted = 0 THEN
    -- An earlier tap queued everyone: the offer is done.
    UPDATE public.class_judge_departures SET resolved_judge_id = p_judge_id WHERE class_id = p_class_id;
    RETURN 0;
  END IF;

  WITH ins AS (
  INSERT INTO public.show_lifecycle_email_jobs AS j (
    show_id, step_id, step_type, status, recipient_scope, recipient_person_id,
    recipient_email, recipient_name, subject, idempotency_key, due_at, auto_send,
    judge_changes
  )
  SELECT
    v_show_id, v_step_id, 'judge_changed', 'ready', 'show_recipient', p.id,
    btrim(p.email),
    nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
    'Judge change for ' || coalesce(v_show_name, 'your show'),
    'show-lifecycle-email:' || v_show_id::text || ':judge_changed:person:' || p.id::text
      || ':' || gen_random_uuid()::text,
    now() + interval '5 minutes',
    true,
    jsonb_build_object(p_class_id::text, v_from::text)
  FROM public.people p
  WHERE p.id IN (SELECT r.person_id FROM public.substitute_judge_email_recipients(p_class_id, v_show_id) r)
  ON CONFLICT (show_id, recipient_person_id)
    WHERE step_type = 'judge_changed' AND status = 'ready' AND claimed_until IS NULL
      AND recipient_person_id IS NOT NULL
  DO UPDATE SET
    due_at = now() + interval '5 minutes',
    recipient_email = excluded.recipient_email,
    recipient_name = excluded.recipient_name,
    -- The earliest "was" for a class already on the waiting job stays.
    judge_changes = excluded.judge_changes || j.judge_changes
  -- Never change a job the sender has claimed: it plans its email from judge_changes at claim time
  -- and, once the provider took it, only records it as sent.
  WHERE (j.claimed_until IS NULL OR j.claimed_until <= now())
    AND NOT EXISTS (
      SELECT 1 FROM public.show_lifecycle_email_attempts att
       WHERE att.job_id = j.id AND att.resend_message_id IS NOT NULL
    )
  RETURNING j.recipient_person_id
  ), queued AS (
    SELECT coalesce(array_agg(ins.recipient_person_id), '{}'::uuid[]) AS ids FROM ins
  )
  -- Only people whose job was really inserted or merged are recorded. A person whose email is
  -- going out right now is not in the index (MYK9-2347): they get a job of their own.
  UPDATE public.class_judge_departures d
     SET notified_person_ids = d.notified_person_ids || queued.ids
    FROM queued
   WHERE d.class_id = p_class_id
  RETURNING cardinality(queued.ids) INTO v_count;

  -- Everyone covered: the offer is done. Someone not covered (the merge refused) keeps it up.
  IF v_count >= v_wanted THEN
    UPDATE public.class_judge_departures SET resolved_judge_id = p_judge_id WHERE class_id = p_class_id;
  END IF;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_substitute_judge_emails(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.queue_substitute_judge_emails(uuid, uuid) TO authenticated;

COMMIT;
