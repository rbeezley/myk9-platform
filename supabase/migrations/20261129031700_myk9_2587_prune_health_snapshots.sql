-- MYK9-2587 -- system_health_snapshots gets one row every 5 minutes from continuous-health-check
-- and nothing deleted them (33k rows, 55 MB, the largest table, oldest 2026-07-04).
--
-- Readers of the history and the oldest row each needs:
--   * health board (useSystemHealthSnapshots): newest 12 rows by created_at desc.
--   * daily-health-snapshot-watchdog: today's 07:00-08:00 UTC window, plus the newest row.
--   * load sampler (loadPlatformSampler.ts): a test-run window of minutes to hours.
-- No trend view reads further back, so 30 days is already generous; it is the floor.
--
-- Same shape as cron-run-history-retention: a bare delete in the cron command, unscheduled first.
-- Daily, because the table gains ~290 rows a day; the first run clears the backlog in one delete
-- (about 25k rows), which is small. cron.job_run_details records each run like every other job.
-- Deleted rows free space for reuse after autovacuum, not immediately.

begin;

select cron.unschedule(jobid) from cron.job where jobname = 'prune-health-snapshots';
select cron.schedule(
  'prune-health-snapshots',
  '41 5 * * *',
  $$delete from public.system_health_snapshots where created_at < now() - interval '30 days'$$
);

commit;
