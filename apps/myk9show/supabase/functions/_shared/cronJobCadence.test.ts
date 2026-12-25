// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { cronJobStaleAfterMs } from './healthCheckCadence';
import { buildSnapshot, type RawCronJob } from './systemHealthChecks';

const NOW = Date.parse('2026-07-16T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WEEKLY = 'support-question-digest';

function backgroundJobs(over: RawCronJob, msAgo: number) {
  const at = new Date(NOW - msAgo).toISOString();
  const job: RawCronJob = {
    active: true,
    dispatches_http: false,
    last_status: 'succeeded',
    last_start: at,
    last_end: at,
    ...over,
  };
  const snapshot = buildSnapshot({ cron_jobs: [job] }, { now: NOW });
  return snapshot.checks.find(c => c.key === 'background_jobs');
}

describe('background_jobs overdue limit follows each job schedule (MYK9-3557)', () => {
  it('is ok for a weekly job 3 days after a good run', () => {
    expect(backgroundJobs({ jobname: WEEKLY }, 3 * DAY)?.status).toBe('ok');
  });

  it('warns for a weekly job 9 days after its last run', () => {
    const check = backgroundJobs({ jobname: WEEKLY }, 9 * DAY);
    expect(check?.status).toBe('warn');
    expect(check?.detail).toContain(WEEKLY);
  });

  it('warns for a daily job 27 hours after its last run', () => {
    expect(backgroundJobs({ jobname: 'some-daily-job' }, 27 * HOUR)?.status).toBe('warn');
  });

  it('fails for a weekly job whose run failed', () => {
    const over = { jobname: WEEKLY, last_status: 'failed' };
    expect(backgroundJobs(over, 3 * DAY)?.status).toBe('fail');
  });
});

// The probe does not report a job's schedule, so the limits are listed by job
// name. This reads the migrations so a new slow job cannot be left off the list.
describe('every slower-than-daily cron job in the migrations has its own limit', () => {
  const dir = resolve(__dirname, '../../../../../supabase/migrations');
  const schedules = new Map<string, string>();
  for (const file of readdirSync(dir)
    .filter(name => name.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(resolve(dir, file), 'utf8').replace(/^\s*--.*$/gm, '');
    for (const match of sql.matchAll(/cron\.schedule\(\s*'([^']+)',\s*'([^']+)'/g)) {
      schedules.set(match[1] ?? '', match[2] ?? '');
    }
  }
  // Day-of-month, month and day-of-week all "*" means it runs at least daily.
  const slower = [...schedules].filter(([, cron]) =>
    cron
      .split(/\s+/)
      .slice(2)
      .some(field => field !== '*')
  );

  it('finds the schedules', () => {
    expect(schedules.size).toBeGreaterThan(20);
    expect(slower.map(([name]) => name)).toContain(WEEKLY);
  });

  it.each(slower)('%s (%s) allows more than a day between runs', name => {
    expect(cronJobStaleAfterMs(name)).toBeGreaterThan(7 * DAY);
  });
});
