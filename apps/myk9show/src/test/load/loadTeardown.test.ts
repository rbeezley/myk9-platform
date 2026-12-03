import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUIET_WINDOW_MS,
  drainScoringWork,
  hasQuietRollbackWindow,
  isScoringWorkerQuery,
  type RollbackSample,
  type ScoringDrainPort,
} from './loadTeardown';

/**
 * A scripted target: each sample read returns the next scripted value (the last
 * repeats), on a fake clock the drain itself advances by sleeping.
 */
function scriptedTarget(
  script: readonly Pick<RollbackSample, 'scoringWorkers' | 'rollbackCount'>[]
) {
  let clock = 0;
  let reads = 0;
  const events: string[] = [];
  const port: ScoringDrainPort = {
    cancelScoringWorkers: async () => {
      events.push('cancel');
    },
    readRollbackSample: async () => {
      const sample = script[Math.min(reads, script.length - 1)];
      reads += 1;
      events.push('sample');
      return sample;
    },
    now: () => clock,
    sleep: async ms => {
      clock += ms;
    },
  };
  return { port, events };
}

describe('drainScoringWork (cleanup refuses to reseed until quiet)', () => {
  it('cancels in-flight scoring before it reads the first sample', async () => {
    const { port, events } = scriptedTarget([{ scoringWorkers: 0, rollbackCount: 5 }]);
    await drainScoringWork(port);
    expect(events[0]).toBe('cancel');
    expect(events[1]).toBe('sample');
  });

  it('resolves only after the quiet window spans the full wall-clock duration', async () => {
    const { port } = scriptedTarget([{ scoringWorkers: 0, rollbackCount: 5 }]);
    const samples = await drainScoringWork(port, { pollMs: 5_000 });
    const quietFor = samples.at(-1)!.sampledAtMs! - samples[0].sampledAtMs!;
    expect(quietFor).toBeGreaterThanOrEqual(DEFAULT_QUIET_WINDOW_MS);
    // Three back-to-back samples are not enough on their own.
    expect(samples.length).toBeGreaterThan(3);
  });

  it('restarts the window when the rollback counter moves, then waits it out again', async () => {
    const { port } = scriptedTarget([
      { scoringWorkers: 0, rollbackCount: 5 },
      { scoringWorkers: 0, rollbackCount: 5 },
      { scoringWorkers: 0, rollbackCount: 5 },
      { scoringWorkers: 0, rollbackCount: 2_360 },
      { scoringWorkers: 0, rollbackCount: 2_360 },
    ]);
    const samples = await drainScoringWork(port, { pollMs: 5_000 });
    const quietStart = samples.findIndex(sample => sample.rollbackCount === 2_360);
    expect(samples.at(-1)!.sampledAtMs! - samples[quietStart].sampledAtMs!).toBeGreaterThanOrEqual(
      DEFAULT_QUIET_WINDOW_MS
    );
  });

  it('re-cancels while scoring workers remain, and waits for them to reach zero', async () => {
    const { port, events } = scriptedTarget([
      { scoringWorkers: 3, rollbackCount: 5 },
      { scoringWorkers: 1, rollbackCount: 9 },
      { scoringWorkers: 0, rollbackCount: 9 },
    ]);
    await drainScoringWork(port);
    expect(events.filter(event => event === 'cancel')).toHaveLength(3);
  });

  it('fails closed when scoring workers never reach zero', async () => {
    const { port } = scriptedTarget([{ scoringWorkers: 1, rollbackCount: 5 }]);
    await expect(drainScoringWork(port)).rejects.toThrow(/Cleanup refused to reseed/);
  });

  it('fails closed when rollbacks keep growing (the run 30554514528 storm)', async () => {
    let rollbacks = 0;
    const { port } = scriptedTarget([{ scoringWorkers: 0, rollbackCount: 0 }]);
    port.readRollbackSample = async () => {
      rollbacks += 2_355 * 5;
      return { scoringWorkers: 0, rollbackCount: rollbacks };
    };
    await expect(drainScoringWork(port)).rejects.toThrow(/did not stay quiet/);
  });

  it('fails closed on an unreadable sample instead of treating it as quiet', async () => {
    const { port } = scriptedTarget([{ scoringWorkers: Number.NaN, rollbackCount: 5 }]);
    await expect(drainScoringWork(port)).rejects.toThrow(/unreadable/);
  });

  it('fails closed when a sample read itself errors', async () => {
    const { port } = scriptedTarget([{ scoringWorkers: 0, rollbackCount: 5 }]);
    port.readRollbackSample = async () => {
      throw new Error('psql: connection refused');
    };
    await expect(drainScoringWork(port)).rejects.toThrow(/connection refused/);
  });
});

describe('load teardown safety', () => {
  it('recognizes only the controlled scoring RPC as a scoring worker', () => {
    expect(isScoringWorkerQuery('SELECT public.ringside_update_entry($1, $2, $3)')).toBe(true);
    expect(isScoringWorkerQuery('SELECT public.entries_replica($1)')).toBe(false);
  });

  it('requires zero workers and three unchanged rollback samples', () => {
    expect(
      hasQuietRollbackWindow([
        { scoringWorkers: 2, rollbackCount: 100 },
        { scoringWorkers: 0, rollbackCount: 101 },
        { scoringWorkers: 0, rollbackCount: 101 },
        { scoringWorkers: 0, rollbackCount: 101 },
      ])
    ).toBe(true);
  });

  it('rejects an active worker or changing rollback counter', () => {
    expect(
      hasQuietRollbackWindow([
        { scoringWorkers: 0, rollbackCount: 100 },
        { scoringWorkers: 1, rollbackCount: 100 },
        { scoringWorkers: 0, rollbackCount: 100 },
        { scoringWorkers: 0, rollbackCount: 100 },
      ])
    ).toBe(false);
    expect(
      hasQuietRollbackWindow([
        { scoringWorkers: 0, rollbackCount: 100 },
        { scoringWorkers: 0, rollbackCount: 101 },
        { scoringWorkers: 0, rollbackCount: 102 },
        { scoringWorkers: 0, rollbackCount: 103 },
      ])
    ).toBe(false);
  });

  it('uses the typed drain helper on the workflow cleanup path', () => {
    const cleanupSource = readFileSync(
      resolve(__dirname, '../../../scripts/load-cleanup.ts'),
      'utf8'
    );

    expect(cleanupSource).toContain('drainScoringWork(');
    expect(cleanupSource).toContain('quietWindowMs: DEFAULT_QUIET_WINDOW_MS');
    expect(cleanupSource).toContain('SCORING_WORKER_QUERY_FRAGMENT');
    expect(cleanupSource).toContain('cancelScoringWorkers');
    expect(cleanupSource).toContain('pg_cancel_backend');
    expect(cleanupSource).toContain('pg_stat_activity.datname = current_database()');
    expect(cleanupSource).not.toMatch(/\n\s+AND datname = current_database\(\)/);
    expect(cleanupSource).toContain('query_start >= to_timestamp');
    expect(cleanupSource).toContain('LOAD_TEST_OWNED_SINCE_US');
    expect(cleanupSource).toContain('SUPABASE_DB_URL');
    expect(cleanupSource).toContain('process.exitCode = 1');
  });
});
