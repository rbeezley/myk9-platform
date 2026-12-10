-- MYK9-2909 -- pg_cron's run history keeps 24 hours, not 7 days.
--
-- cron.job_run_details belongs to supabase_admin, so no index can be added, and the health probe
-- (system_health_probe) and class_results_push_health() both read it in full every five minutes.
-- At 7 days it holds ~22k rows; the pair, the 1-minute sampler and the retry job are the largest
-- sequential-scan reader in the database. 24 hours holds ~3k rows, so each probe read is ~7x smaller.
--
-- Readers and what each needs (checked 2026-12-10):
--   * system_health_probe: each job's latest run (looks back at most 8 days; the weekly
--     support-question-digest is the longest cadence).
--   * class_results_push_health: the retry job's latest run and its latest success.
--   * load sampler (loadPlatformSampler.ts): a test-run window of minutes to hours.
-- Runbooks also ask an operator to read a job's last five runs (go-live-runbook.md L914 and L1067,
-- stripe-platform-setup.md L319: `limit 3` and `limit 5` on nightly-show-payouts).
-- So every job still in cron.job keeps its five latest runs and its latest successful run however old,
-- plus 24 hours of all runs. A removed or recreated job's old id ages out like any other row.
--
-- Same shape as the 7-day job from 20261008124700: unscheduled first, then scheduled hourly at :23.

begin;

select cron.unschedule(jobid) from cron.job where jobname = 'cron-run-history-retention';
select cron.schedule(
  'cron-run-history-retention',
  '23 * * * *',
  $$delete from cron.job_run_details d
    where coalesce(d.end_time, d.start_time) < now() - interval '24 hours'
      and d.runid not in (
        select runid from (
          select runid, row_number() over (
            partition by jobid order by start_time desc nulls last, runid desc) as rn
          from cron.job_run_details
          where jobid in (select jobid from cron.job)) latest
        where rn <= 5)
      and d.runid not in (
        select distinct on (jobid) runid from cron.job_run_details
        where status = 'succeeded' and jobid in (select jobid from cron.job)
        order by jobid, end_time desc nulls last, runid desc)$$
);

commit;
