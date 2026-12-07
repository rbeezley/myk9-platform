import { describe, it, expect } from 'vitest';
import {
  judgePayoutRun,
  parsePayoutRun,
  PAYOUT_RUN_FINISH_GRACE_MS,
  PAYOUT_RUN_START_GRACE_MS,
} from './payoutRunCheck';
import { buildSnapshot, PAYOUT_CRON_JOB } from './systemHealthChecks';

const NOW = Date.parse('2026-12-07T02:40:00.000Z');
const MIN = 60 * 1000;
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

const run = (over: Record<string, unknown> = {}) => ({
  started_at: iso(29 * MIN),
  finished_at: iso(28 * MIN),
  outcome: 'ok',
  detail: null,
  ...over,
});

/** The payout_cron check as the runner builds it, for a dispatch `dispatchedAgo` ms ago. */
function payoutCron(payoutRun: unknown, dispatchedAgo = 30 * MIN) {
  const snap = buildSnapshot(
    {
      probed_at: iso(0),
      cron_jobs: [
        {
          jobname: PAYOUT_CRON_JOB,
          active: true,
          dispatches_http: true,
          last_status: 'succeeded',
          last_start: iso(dispatchedAgo),
          last_end: iso(dispatchedAgo),
        },
      ],
      payout_run: payoutRun,
    },
    { now: NOW }
  );
  return snap.checks.find(c => c.key === 'payout_cron')!;
}

describe('payout_cron with the run record (MYK9-2845)', () => {
  it('is ok when the run started after the dispatch and finished cleanly', () => {
    const check = payoutCron(run());
    expect(check.status).toBe('ok');
    expect(check.verification).toBeUndefined();
    expect(check.detail).toBe(
      `${PAYOUT_CRON_JOB} payout run started at ${iso(29 * MIN)} and finished at ${iso(28 * MIN)}`
    );
  });

  it('fails when the request was sent but no run started (refused call, boot crash)', () => {
    const check = payoutCron(
      run({ started_at: iso(24 * 60 * MIN), finished_at: iso(24 * 60 * MIN) })
    );
    expect(check.status).toBe('fail');
    expect(check.verification).toBeUndefined();
    expect(check.detail).toContain('the payout run never started');
    expect(check.detail).toContain(`last recorded start ${iso(24 * 60 * MIN)}`);
  });

  it('fails when no run has ever been recorded', () => {
    const check = payoutCron(run({ started_at: null, finished_at: null, outcome: null }));
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('never started');
    expect(check.detail).not.toContain('last recorded start');
  });

  it('waits, amber but proven, while the run is inside its start window', () => {
    const check = payoutCron(
      run({ started_at: iso(24 * 60 * MIN), finished_at: iso(24 * 60 * MIN) }),
      PAYOUT_RUN_START_GRACE_MS - MIN
    );
    expect(check.status).toBe('warn');
    expect(check.verification).toBeUndefined();
    expect(check.detail).toContain('waiting for the payout run to start');
  });

  it('fails with the reason when the run stopped with an error', () => {
    const check = payoutCron(
      run({ outcome: 'error', detail: 'Eligible-shows query failed\nmore lines' })
    );
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('stopped with an error: Eligible-shows query failed');
    expect(check.detail).not.toContain('more lines');
  });

  it('is ok while a started run is inside its finish window', () => {
    const check = payoutCron(
      run({ started_at: iso(5 * MIN), finished_at: null, outcome: null }),
      6 * MIN
    );
    expect(check.status).toBe('ok');
    expect(check.detail).toContain('still running');
  });

  it('fails when a started run never recorded finishing', () => {
    const startedAgo = PAYOUT_RUN_FINISH_GRACE_MS + MIN;
    const check = payoutCron(
      run({ started_at: iso(startedAgo), finished_at: null, outcome: null }),
      startedAgo + MIN
    );
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('never recorded finishing');
  });

  it('stays Unverified, never ok, when the run record cannot be read', () => {
    for (const raw of [undefined, null, 'junk', { error: 'permission denied' }]) {
      const check = payoutCron(raw);
      expect(check.status).toBe('warn');
      expect(check.verification).toBe('unprovable');
      expect(check.detail).toContain('cannot confirm the payout run started');
    }
    expect(payoutCron({ error: 'permission denied' }).detail).toContain('permission denied');
  });

  it('keeps the scheduler verdict when the dispatch itself failed', () => {
    const snap = buildSnapshot(
      {
        probed_at: iso(0),
        cron_jobs: [
          {
            jobname: PAYOUT_CRON_JOB,
            active: true,
            dispatches_http: true,
            last_status: 'failed',
            last_start: iso(MIN),
            last_end: iso(MIN),
            last_message: 'ERROR:  Missing Vault secret',
          },
        ],
        payout_run: run(),
      },
      { now: NOW }
    );
    const check = snap.checks.find(c => c.key === 'payout_cron')!;
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('Missing Vault secret');
  });
});

describe('judgePayoutRun', () => {
  it('counts a start a little before the recorded dispatch end as this dispatch', () => {
    const verdict = judgePayoutRun(
      iso(30 * MIN),
      parsePayoutRun(run({ started_at: iso(31 * MIN) })),
      NOW
    );
    expect(verdict.status).toBe('ok');
  });

  it('treats an unknown outcome on a finished run as not finished', () => {
    const read = parsePayoutRun(run({ outcome: 'maybe' }));
    expect(read.ok && read.run.outcome).toBeNull();
    expect(judgePayoutRun(iso(30 * MIN), read, NOW).status).toBe('ok');
    expect(judgePayoutRun(iso(30 * MIN), read, NOW).detail).toContain('still running');
  });
});
