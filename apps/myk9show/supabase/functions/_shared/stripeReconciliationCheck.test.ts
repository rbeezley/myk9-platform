// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { firstScheduledRunMs, stripeReconciliationCheck } from './stripeReconciliationCheck';
import { buildSnapshot } from './systemHealthChecks';

const NOW = Date.parse('2026-11-29T09:00:00Z');
const CHECKED = '2026-11-29T09:00:00.000Z';
const SCHEDULED = '2026-11-29T01:00:00Z'; // first run 2026-11-29T03:30Z, due by 2026-11-30T05:30Z

const okResult = {
  status: 'ok',
  mode: 'test',
  counts: { charges: 41, refunds: 3, transfers: 2, disputes: 0 },
  differences: 0,
};

const stored = (result: unknown, finishedAt: string | null) => ({
  scheduled_at: SCHEDULED,
  finished_at: finishedAt,
  result,
});

describe('stripeReconciliationCheck', () => {
  it('ok with counts', () => {
    expect(
      stripeReconciliationCheck(stored(okResult, '2026-11-29T03:31:00Z'), CHECKED, NOW)
    ).toEqual({
      key: 'stripe_reconciliation',
      label: 'Nightly Stripe check',
      checked_at: CHECKED,
      status: 'ok',
      detail:
        '41 charges, 3 refunds, 2 transfers, 0 disputes compared, 0 differences (2026-11-29T03:31:00.000Z, test mode)',
      delta_value: 0,
    });
  });

  it('warn with the number of differences', () => {
    const check = stripeReconciliationCheck(
      stored({ ...okResult, status: 'warn', differences: 2 }, '2026-11-29T03:31:00Z'),
      CHECKED,
      NOW
    );
    expect(check.status).toBe('warn');
    expect(check.detail).toContain('2 differences');
    expect(check.delta_value).toBe(2);
  });

  it('fail when Stripe could not be read', () => {
    const check = stripeReconciliationCheck(
      stored(
        { ...okResult, status: 'fail', error: 'Stripe API is unavailable' },
        '2026-11-29T03:31:00Z'
      ),
      CHECKED,
      NOW
    );
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('Stripe could not be read: Stripe API is unavailable');
  });

  it('fail when an alert for a difference was not saved', () => {
    const check = stripeReconciliationCheck(
      stored(
        { ...okResult, status: 'warn', differences: 3, alerts_not_saved: 2 },
        '2026-11-29T03:31:00Z'
      ),
      CHECKED,
      NOW
    );
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('2 alerts for differences could not be saved');
  });

  it('fail when the result is more than 26 hours old', () => {
    const check = stripeReconciliationCheck(stored(okResult, '2026-11-28T06:59:00Z'), CHECKED, NOW);
    expect(check.status).toBe('fail');
    expect(check.detail).toBe('did not run last night (last result 2026-11-28T06:59:00.000Z)');
  });

  it('warn before the first run is due, fail once it is due and nothing ran', () => {
    const before = stripeReconciliationCheck(stored(null, null), CHECKED, NOW);
    expect(before).toMatchObject({ status: 'warn', verification: 'unprovable' });
    expect(before.detail).toContain('first run not due yet');

    const after = stripeReconciliationCheck(
      stored(null, null),
      CHECKED,
      Date.parse('2026-11-30T05:31:00Z')
    );
    expect(after).toMatchObject({
      status: 'fail',
      detail: 'the nightly Stripe check has never run',
    });
  });

  it('fail when the result could not be read or was not reported', () => {
    expect(
      stripeReconciliationCheck({ error: 'function does not exist' }, CHECKED, NOW).status
    ).toBe('fail');
    expect(stripeReconciliationCheck(undefined, CHECKED, NOW).status).toBe('fail');
  });

  it('the first scheduled run is the next 03:30 UTC', () => {
    expect(new Date(firstScheduledRunMs(Date.parse('2026-11-29T01:00:00Z'))).toISOString()).toBe(
      '2026-11-29T03:30:00.000Z'
    );
    expect(new Date(firstScheduledRunMs(Date.parse('2026-11-29T03:30:00Z'))).toISOString()).toBe(
      '2026-11-30T03:30:00.000Z'
    );
  });
});

describe('buildSnapshot carries the reconciliation result on every run', () => {
  it('a continuous snapshot reports it, and a stale result fails only this check', () => {
    const facts = {
      probed_at: CHECKED,
      platform_settings_singleton: { count: 1 },
    };
    const fresh = buildSnapshot(
      { ...facts, stripe_reconciliation: stored(okResult, '2026-11-29T03:31:00Z') },
      { now: NOW, mode: 'continuous' }
    );
    const stale = buildSnapshot(
      { ...facts, stripe_reconciliation: stored(okResult, '2026-11-28T06:59:00Z') },
      { now: NOW, mode: 'continuous' }
    );
    const byKey = (s: typeof fresh) => new Map(s.checks.map(c => [c.key, c]));

    expect(byKey(fresh).get('stripe_reconciliation')?.status).toBe('ok');
    expect(byKey(stale).get('stripe_reconciliation')?.status).toBe('fail');
    for (const [key, check] of byKey(fresh)) {
      if (key === 'stripe_reconciliation') continue;
      expect(byKey(stale).get(key)).toEqual(check);
    }
  });
});
