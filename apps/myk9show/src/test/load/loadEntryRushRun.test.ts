import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RushSessionResult } from './loadEntryRushExhibitor';
import { buildRushShardArtifact, rushRunFromEnv, writeRushShardArtifact } from './loadEntryRushRun';
import { RushContextGate } from './loadEntryRushShard';

const NOW = 1_800_000_000_000;
const BASE = {
  RUSH_STEP: '50',
  RUSH_EXHIBITOR_PASSWORD: 'pw',
  STRIPE_TEST_SECRET_KEY: 'sk_test_x',
  MYK9_E2E_STRIPE_WEBHOOK_SECRET: 'whsec_x',
};

describe('entry-rush run config', () => {
  it('defaults to one local runner starting shortly', () => {
    const config = rushRunFromEnv(BASE, NOW);
    expect(config).toMatchObject({
      step: 50,
      shard: { index: 0, count: 1 },
      runId: `local-${NOW}`,
      startAtMs: NOW + 5_000,
      contextLimit: 7,
    });
  });

  it('refuses a live or missing Stripe key before any browser opens', () => {
    expect(() => rushRunFromEnv({ ...BASE, STRIPE_TEST_SECRET_KEY: 'sk_live_x' }, NOW)).toThrow(
      /sandbox/
    );
    expect(() => rushRunFromEnv({ ...BASE, STRIPE_TEST_SECRET_KEY: '' }, NOW)).toThrow(/sandbox/);
  });

  it('refuses an unknown step, a bad shard, a late start and any delivery but the runner', () => {
    expect(() => rushRunFromEnv({ ...BASE, RUSH_STEP: '75' }, NOW)).toThrow(RangeError);
    expect(() =>
      rushRunFromEnv({ ...BASE, RUSH_SHARD_COUNT: '16', RUSH_SHARD_INDEX: '16' }, NOW)
    ).toThrow(/out of range/);
    expect(() => rushRunFromEnv({ ...BASE, RUSH_START_AT: String(NOW - 6_000) }, NOW)).toThrow(
      /missed the shared start/
    );
    for (const delivery of ['stripe', 'email']) {
      expect(() => rushRunFromEnv({ ...BASE, RUSH_WEBHOOK_DELIVERY: delivery }, NOW)).toThrow(
        /"runner" for a local run/
      );
    }
    expect(() => rushRunFromEnv({ ...BASE, RUSH_WEBHOOK_DELIVERY: 'runner' }, NOW, true)).toThrow(
      /"stripe" for a hosted run/
    );
    expect(() => rushRunFromEnv({ ...BASE, MYK9_E2E_STRIPE_WEBHOOK_SECRET: ' ' }, NOW)).toThrow(
      /MYK9_E2E_STRIPE_WEBHOOK_SECRET/
    );
    expect(() => rushRunFromEnv({ ...BASE, RUSH_EXHIBITOR_PASSWORD: '' }, NOW)).toThrow(
      /RUSH_EXHIBITOR_PASSWORD/
    );
  });
});

describe('entry-rush together run config', () => {
  it('signs in ahead of the start, and only where each runner can hold its share', () => {
    expect(rushRunFromEnv(BASE, NOW).arrival).toBe('ramp');
    expect(
      rushRunFromEnv({ ...BASE, RUSH_ARRIVAL: 'together', RUSH_SHARD_COUNT: '16' }, NOW)
    ).toMatchObject({ arrival: 'together', startAtMs: NOW + 120_000 });
    expect(() => rushRunFromEnv({ ...BASE, RUSH_ARRIVAL: 'together' }, NOW)).toThrow(
      /cannot arrive together/
    );
    expect(() => rushRunFromEnv({ ...BASE, RUSH_ARRIVAL: 'all' }, NOW)).toThrow(/ramp.*together/);
  });
});

describe('entry-rush hosted run config', () => {
  it('lets Stripe deliver, so the runner needs no webhook secret', () => {
    const env = { ...BASE, MYK9_E2E_STRIPE_WEBHOOK_SECRET: '' };
    expect(rushRunFromEnv(env, NOW, true).delivery).toBe('stripe');
    expect(() => rushRunFromEnv(env, NOW)).toThrow(/MYK9_E2E_STRIPE_WEBHOOK_SECRET/);
  });

  it('still refuses a live Stripe key on a hosted run', () => {
    expect(() =>
      rushRunFromEnv({ ...BASE, STRIPE_TEST_SECRET_KEY: 'sk_live_x' }, NOW, true)
    ).toThrow(/sandbox/);
  });
});

describe('entry-rush shard artifact', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('flattens results and writes the bare ledger reconcile reads', () => {
    const result: RushSessionResult = {
      exhibitorNumber: 1,
      timings: [{ kind: 'page', label: 'show-page', ms: 800 }],
      operations: [{ kind: 'read', label: 'show-page', ok: true }],
      ledger: { exhibitorNumber: 1, lines: [], outcome: { kind: 'waitlist_only' } },
      plannedAtMs: NOW + 1_000,
      startedAtMs: NOW + 1_120,
    };
    const artifact = buildRushShardArtifact(rushRunFromEnv(BASE, NOW), 2, [result]);
    expect(artifact).toMatchObject({
      sessionsPlanned: 2,
      sessionsEnded: 1,
      startLagP95Ms: 120,
      rampMs: 120_000,
      arrivals: [{ exhibitorNumber: 1, plannedAtMs: NOW + 1_000, startedAtMs: NOW + 1_120 }],
    });
    dir = mkdtempSync(join(tmpdir(), 'rush-artifact-'));
    const paths = writeRushShardArtifact(artifact, dir);
    expect(JSON.parse(readFileSync(paths.ledgerPath, 'utf8'))).toEqual([result.ledger]);
  });
});

describe('runner context gate', () => {
  it('never holds more flows open than its limit', async () => {
    const gate = new RushContextGate(2);
    let open = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        gate.run(async () => {
          open += 1;
          peak = Math.max(peak, open);
          await new Promise(resolve => setTimeout(resolve, 5));
          open -= 1;
        })
      )
    );
    expect(peak).toBe(2);
  });

  it('frees its slot when a flow throws', async () => {
    const gate = new RushContextGate(1);
    await expect(gate.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(gate.run(async () => 'next')).resolves.toBe('next');
  });
});
