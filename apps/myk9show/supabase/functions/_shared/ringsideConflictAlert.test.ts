import { describe, expect, it, vi } from 'vitest';

import {
  anyLiveTrialToday,
  isLiveTrialToday,
  RINGSIDE_ALERT_DEDUPE_KEY,
  RINGSIDE_ALERT_SOURCE,
  runRingsideConflictAlert,
} from './ringsideConflictAlert';
import type { SnapshotCheck } from './systemHealthChecks';

function check(overrides: Partial<SnapshotCheck> = {}): SnapshotCheck {
  return {
    key: 'ringside_conflicts',
    label: 'Ringside conflicts',
    status: 'fail',
    detail: '5,000 conflicts this window <b>x</b>',
    checked_at: '2026-12-03T00:00:00Z',
    counter_value: 9000,
    delta_value: 5000,
    measured: true,
    ...overrides,
  };
}

const NOW = Date.parse('2026-12-03T18:00:00Z');

function harness(live: boolean | { error: string } = true, resolved = 1) {
  const raiseAlert = vi.fn().mockResolvedValue({ insertOutcome: 'inserted' });
  const resolveAlert = vi.fn().mockResolvedValue(resolved);
  const hasShowDayToday = vi.fn().mockResolvedValue(live);
  const lastAlertCreatedAt = vi.fn().mockResolvedValue(null);
  return {
    raiseAlert,
    resolveAlert,
    hasShowDayToday,
    lastAlertCreatedAt,
    run: (checks: SnapshotCheck[]) =>
      runRingsideConflictAlert(checks, {
        now: () => NOW,
        hasShowDayToday,
        lastAlertCreatedAt,
        raiseAlert,
        resolveAlert,
      }),
  };
}

describe('ringside alert cooldown', () => {
  it('does not raise when a row for this storm was created in the last 30 minutes, resolved or not', async () => {
    const h = harness(true);
    h.lastAlertCreatedAt.mockResolvedValue(new Date(NOW - 10 * 60_000).toISOString());
    expect(await h.run([check()])).toEqual({ status: 'cooling_down' });
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('raises when the newest row is older than 30 minutes', async () => {
    const h = harness(true);
    h.lastAlertCreatedAt.mockResolvedValue(new Date(NOW - 31 * 60_000).toISOString());
    expect(await h.run([check()])).toEqual({ status: 'raised' });
  });

  it('reports a failed cooldown read without raising', async () => {
    const h = harness(true);
    h.lastAlertCreatedAt.mockResolvedValue({ error: 'boom' });
    expect(await h.run([check()])).toEqual({ status: 'error', message: 'boom' });
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });
});

describe('anyLiveTrialToday', () => {
  const live = { date: '2026-12-03', timezone: 'America/Chicago', status: 'upcoming' };
  const stale = { date: '2026-12-01', timezone: 'America/Chicago', status: 'upcoming' };
  const full = (row: unknown) => Array.from({ length: 1000 }, () => row);

  it('finds a live trial on a later page', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({ data: full(stale), error: null })
      .mockResolvedValueOnce({ data: [live], error: null });
    expect(await anyLiveTrialToday(fetchPage, NOW)).toBe(true);
    expect(fetchPage).toHaveBeenNthCalledWith(1, 0, 999);
    expect(fetchPage).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it('is false after the last short page with no live trial', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ data: [stale], error: null });
    expect(await anyLiveTrialToday(fetchPage, NOW)).toBe(false);
  });

  it('reports a page failure', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ data: null, error: { message: 'down' } });
    expect(await anyLiveTrialToday(fetchPage, NOW)).toEqual({ error: 'down' });
  });
});

describe('runRingsideConflictAlert', () => {
  it('raises one platform-level urgent row while a show is on today', async () => {
    const h = harness(true);
    expect(await h.run([check()])).toEqual({ status: 'raised' });
    expect(h.raiseAlert).toHaveBeenCalledTimes(1);
    const [, html, opts] = h.raiseAlert.mock.calls[0];
    expect(opts).toMatchObject({
      source: RINGSIDE_ALERT_SOURCE,
      dedupeKey: 'ringside-conflicts',
      urgent: true,
      pageKind: 'ringside_conflicts',
      skipEmailOnDuplicate: true,
    });
    expect(opts).not.toHaveProperty('pageShowId');
    expect(html).not.toContain('<b>');
    expect(h.resolveAlert).not.toHaveBeenCalled();
  });

  it('writes no urgent row when no show is on today', async () => {
    const h = harness(false);
    expect(await h.run([check()])).toEqual({ status: 'no_show_day' });
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('resolves the row when the check falls back under the threshold', async () => {
    const h = harness(true, 1);
    expect(await h.run([check({ status: 'ok' })])).toEqual({ status: 'resolved', count: 1 });
    expect(h.resolveAlert).toHaveBeenCalledWith(
      RINGSIDE_ALERT_SOURCE,
      RINGSIDE_ALERT_DEDUPE_KEY,
      expect.any(String)
    );
    expect(h.raiseAlert).not.toHaveBeenCalled();
    expect(h.hasShowDayToday).not.toHaveBeenCalled();
  });

  it('leaves the row alone on a warn, so a fail/warn/fail run pages once', async () => {
    const h = harness(true, 1);
    expect(await h.run([check({ status: 'warn' })])).toEqual({ status: 'steady' });
    expect(h.resolveAlert).not.toHaveBeenCalled();
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('keeps the row open through a baseline or counter-reset ok that measured nothing', async () => {
    const h = harness(true, 1);
    expect(await h.run([check({ status: 'ok', measured: undefined })])).toEqual({
      status: 'steady',
    });
    expect(h.resolveAlert).not.toHaveBeenCalled();
  });

  it('reports a failed insert as an error, not raised', async () => {
    const h = harness(true);
    h.raiseAlert.mockResolvedValue({ insertOutcome: 'insert_failed' });
    expect((await h.run([check()])).status).toBe('error');
  });

  it('treats a dedupe hit on an open row as steady, not a fresh alert', async () => {
    const h = harness(true);
    h.raiseAlert.mockResolvedValue({ insertOutcome: 'deduped' });
    expect(await h.run([check()])).toEqual({ status: 'steady' });
  });

  it('follows the show-day reader', async () => {
    const yes = harness(true);
    const no = harness(false);
    expect((await yes.run([check()])).status).toBe('raised');
    expect((await no.run([check()])).status).toBe('no_show_day');
  });

  it('neither raises nor resolves when the check is unprovable', async () => {
    const h = harness(true);
    expect(await h.run([check({ status: 'warn', verification: 'unprovable' })])).toEqual({
      status: 'steady',
    });
    expect(h.resolveAlert).not.toHaveBeenCalled();
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('does nothing when the snapshot has no ringside check', async () => {
    const h = harness(true);
    expect(await h.run([])).toEqual({ status: 'no_check' });
  });

  it('reports a read failure without raising', async () => {
    const h = harness({ error: 'boom' });
    expect(await h.run([check()])).toEqual({ status: 'error', message: 'boom' });
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('never throws when the alert write throws', async () => {
    const h = harness(true);
    h.raiseAlert.mockRejectedValue(new Error('down'));
    expect(await h.run([check()])).toEqual({ status: 'error', message: 'down' });
  });
});

describe('isLiveTrialToday', () => {
  // 2026-12-05 03:00 UTC is still Friday 2026-12-04 evening in Los Angeles.
  const now = Date.parse('2026-12-05T03:00:00Z');
  const trial = (over: Partial<Parameters<typeof isLiveTrialToday>[0]> = {}) => ({
    date: '2026-12-04',
    timezone: 'America/Los_Angeles',
    status: 'upcoming',
    ...over,
  });

  it('uses the trial local date, not the UTC date', () => {
    expect(isLiveTrialToday(trial(), now)).toBe(true);
    expect(isLiveTrialToday(trial({ date: '2026-12-05' }), now)).toBe(false);
  });

  it('is not live on the Friday before a Saturday trial', () => {
    const friday = Date.parse('2026-12-04T20:00:00Z');
    expect(isLiveTrialToday(trial({ date: '2026-12-05' }), friday)).toBe(false);
  });

  it('is live for upcoming and in_progress, never cancelled or completed', () => {
    expect(isLiveTrialToday(trial({ status: 'in_progress' }), now)).toBe(true);
    expect(isLiveTrialToday(trial({ status: 'cancelled' }), now)).toBe(false);
    expect(isLiveTrialToday(trial({ status: 'completed' }), now)).toBe(false);
    expect(isLiveTrialToday(trial({ status: null }), now)).toBe(false);
  });

  it('reads a missing or unknown zone as the show default (America/New_York), not UTC', () => {
    // 02:00 UTC on the 6th is still the evening of the 5th in New York.
    const lateEvening = Date.parse('2026-12-06T02:00:00Z');
    for (const timezone of ['Not/AZone', null]) {
      expect(isLiveTrialToday(trial({ timezone, date: '2026-12-05' }), lateEvening)).toBe(true);
    }
  });
});
