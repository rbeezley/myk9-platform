import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    __dirname,
    '../../../../../supabase/migrations/20261210173300_myk9_2909_cron_history_24h_retention.sql'
  ),
  'utf8'
);

describe('cron run history retention (MYK9-2909)', () => {
  it('reschedules the hourly job after unscheduling the old one', () => {
    expect(migration).toMatch(/cron\.unschedule[\s\S]*cron-run-history-retention/);
    expect(migration).toContain("'23 * * * *'");
  });

  it('keeps 24 hours of runs', () => {
    expect(migration).toContain("now() - interval '24 hours'");
    expect(migration).not.toContain("interval '7 days'");
  });

  it('never deletes a job five latest runs or latest success, which the probes and runbooks read', () => {
    expect(migration).toMatch(
      /row_number\(\) over \(\s*partition by jobid order by start_time desc/
    );
    expect(migration).toMatch(/where rn <= 5/);
    expect(migration).toMatch(
      /where status = 'succeeded' and jobid in \(select jobid from cron\.job\)/
    );
    expect(migration.match(/jobid in \(select jobid from cron\.job\)/g)).toHaveLength(2);
  });
});
