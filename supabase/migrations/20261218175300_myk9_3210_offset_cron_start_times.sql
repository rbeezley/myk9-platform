-- MYK9-3210: spread scheduled jobs that all started on the same 5- and 10-minute marks.
--
-- Before: at :00/:05/:10/... access-request-emails, class-results-push-retry, sample-app-presence
-- and continuous-health-check all started in the same second (plus club-follow-alerts and
-- waitlist-offer-expiration at :00/:10/:15 marks). After: each keeps its frequency but starts on
-- its own minute. continuous-health-check, ringside-containment-sampler (safety) and every
-- daily/hourly job are untouched. Only the schedule changes, via cron.alter_job; no command text.
--
--   access-request-emails        */5      -> 2-57/5   (:02, :07, ...)
--   sample-app-presence          */5      -> 3-58/5   (:03, :08, ...)
--   class-results-push-retry     */5      -> 4-59/5   (:04, :09, ...)
--   club-follow-alerts           */10     -> 8-58/10  (:08, :18, ...)
--   waitlist-offer-expiration    */15     -> 12-57/15 (:12, :27, :42, :57)
--
-- A database replayed from migrations (not production) can still hold access-request-emails at its
-- original every-minute schedule (20260925054100); that one is moved to the same every-5 offset
-- production already runs. A job on any other schedule (a manual override) is left alone.
--
-- Rollback: cron.alter_job(jobid, schedule := '*/5 * * * *') (or '*/10' / '*/15') for each.

BEGIN;

DO $$
DECLARE
  v_job record;
BEGIN
  FOR v_job IN
    SELECT * FROM (VALUES
      ('access-request-emails',      '*/5 * * * *',  '2-57/5 * * * *'),
      ('access-request-emails',      '* * * * *',    '2-57/5 * * * *'),
      ('sample-app-presence',        '*/5 * * * *',  '3-58/5 * * * *'),
      ('class-results-push-retry',   '*/5 * * * *',  '4-59/5 * * * *'),
      ('club-follow-alerts',         '*/10 * * * *', '8-58/10 * * * *'),
      ('waitlist-offer-expiration',  '*/15 * * * *', '12-57/15 * * * *')
    ) AS t(jobname, old_schedule, new_schedule)
  LOOP
    -- Only move a job still on the schedule this migration was written against.
    PERFORM cron.alter_job(j.jobid, schedule := v_job.new_schedule)
       FROM cron.job j
      WHERE j.jobname = v_job.jobname
        AND j.schedule = v_job.old_schedule;
  END LOOP;
END
$$;

COMMIT;
