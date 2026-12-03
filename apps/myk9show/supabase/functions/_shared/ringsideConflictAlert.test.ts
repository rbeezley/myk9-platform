import { describe, expect, it, vi } from 'vitest';

import {
  liveTrialDateToday,
  isLiveTrialToday,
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

/** An in-memory operator_alerts: any row blocks the existence check, and a second unresolved insert
 * for a key is a dedupe hit, like the (source, dedupe_key) partial unique index. */
function harness(showDate: string | null | { error: string } = '2026-12-03') {
  const rows = new Map<string, { resolved: boolean }>();
  const raiseAlert = vi.fn(async (_s: string, _h: string, opts: { dedupeKey: string }) => {
    const row = rows.get(opts.dedupeKey);
    if (row && !row.resolved) return { insertOutcome: 'deduped' as const };
    rows.set(opts.dedupeKey, { resolved: false });
    return { insertOutcome: 'inserted' as const };
  });
  const alertExists = vi.fn(async (_source: string, dedupeKey: string) => rows.has(dedupeKey));
  const liveShowDateToday = vi.fn().mockResolvedValue(showDate);
  return {
    rows,
    raiseAlert,
    alertExists,
    liveShowDateToday,
    run: (checks: SnapshotCheck[]) =>
      runRingsideConflictAlert(checks, { liveShowDateToday, alertExists, raiseAlert }),
  };
}

describe('one ringside page per show day', () => {
  it('pages once on the first storm of the day', async () => {
    const h = harness('2026-12-03');
    expect(await h.run([check()])).toEqual({ status: 'raised' });
    expect(h.raiseAlert).toHaveBeenCalledTimes(1);
    expect(h.raiseAlert).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ dedupeKey: 'ringside-conflicts:2026-12-03' })
    );
    expect(await h.run([check()])).toEqual({ status: 'already_paged' });
    expect(h.raiseAlert).toHaveBeenCalledTimes(1);
  });

  it('describes a containment fail neutrally, with no claim the conflict rate is high', async () => {
    const h = harness('2026-12-03');
    const contained = check({ detail: 'containment active, 0 new conflicts', delta_value: 0 });
    expect(await h.run([contained])).toEqual({ status: 'raised' });
    const html = h.raiseAlert.mock.calls[0][1];
    expect(html).not.toMatch(/over the alert threshold/);
    expect(html).toContain('containment active, 0 new conflicts');
  });

  it('does not page again the same day after the owner resolves it by hand', async () => {
    const h = harness('2026-12-03');
    await h.run([check()]);
    h.rows.get('ringside-conflicts:2026-12-03')!.resolved = true;
    expect(await h.run([check()])).toEqual({ status: 'already_paged' });
    expect(h.raiseAlert).toHaveBeenCalledTimes(1);
  });

  it('pages again on the next show-local day', async () => {
    const h = harness('2026-12-03');
    await h.run([check()]);
    h.liveShowDateToday.mockResolvedValue('2026-12-04');
    expect(await h.run([check()])).toEqual({ status: 'raised' });
    expect(h.raiseAlert).toHaveBeenCalledTimes(2);
    expect(h.raiseAlert).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ dedupeKey: 'ringside-conflicts:2026-12-04' })
    );
  });

  it('pages once when two overlapping runs both see no row yet', async () => {
    const h = harness('2026-12-03');
    h.alertExists.mockResolvedValue(false);
    const outcomes = await Promise.all([h.run([check()]), h.run([check()])]);
    expect(outcomes.map(o => o.status).sort()).toEqual(['already_paged', 'raised']);
    expect(h.rows.size).toBe(1);
  });
});

describe('runRingsideConflictAlert', () => {
  it('raises one platform-level urgent row while a show is on today', async () => {
    const h = harness();
    expect(await h.run([check()])).toEqual({ status: 'raised' });
    const [, html, opts] = h.raiseAlert.mock.calls[0];
    expect(opts).toMatchObject({
      source: RINGSIDE_ALERT_SOURCE,
      urgent: true,
      pageKind: 'ringside_conflicts',
      skipEmailOnDuplicate: true,
    });
    expect(opts).not.toHaveProperty('pageShowId');
    expect(html).not.toContain('<b>');
  });

  it('writes no urgent row when no show is on today', async () => {
    const h = harness(null);
    expect(await h.run([check()])).toEqual({ status: 'no_show_day' });
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('does nothing on a warn or ok result', async () => {
    const h = harness();
    expect(await h.run([check({ status: 'warn' })])).toEqual({ status: 'steady' });
    expect(await h.run([check({ status: 'ok' })])).toEqual({ status: 'steady' });
    expect(h.liveShowDateToday).not.toHaveBeenCalled();
    expect(h.raiseAlert).not.toHaveBeenCalled();
  });

  it('reports a failed insert as an error, not raised', async () => {
    const h = harness();
    h.raiseAlert.mockResolvedValue({ insertOutcome: 'insert_failed' as never });
    expect((await h.run([check()])).status).toBe('error');
  });

  it('does nothing when the snapshot has no ringside check', async () => {
    expect(await harness().run([])).toEqual({ status: 'no_check' });
  });

  it('reports a read failure without raising', async () => {
    const h = harness({ error: 'boom' });
    expect(await h.run([check()])).toEqual({ status: 'error', message: 'boom' });
    const g = harness();
    g.alertExists.mockResolvedValue({ error: 'nope' } as never);
    expect(await g.run([check()])).toEqual({ status: 'error', message: 'nope' });
    expect(h.raiseAlert).not.toHaveBeenCalled();
    expect(g.raiseAlert).not.toHaveBeenCalled();
  });

  it('never throws when the alert write throws', async () => {
    const h = harness();
    h.raiseAlert.mockRejectedValue(new Error('down'));
    expect(await h.run([check()])).toEqual({ status: 'error', message: 'down' });
  });
});

describe('liveTrialDateToday', () => {
  const live = { date: '2026-12-03', timezone: 'America/Chicago', status: 'upcoming' };
  const stale = { date: '2026-12-01', timezone: 'America/Chicago', status: 'upcoming' };
  const full = (row: unknown) => Array.from({ length: 1000 }, () => row);

  it('finds a live trial on a later page', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({ data: full(stale), error: null })
      .mockResolvedValueOnce({ data: [live], error: null });
    expect(await liveTrialDateToday(fetchPage, NOW)).toBe('2026-12-03');
    expect(fetchPage).toHaveBeenNthCalledWith(1, 0, 999);
    expect(fetchPage).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it('is null after the last short page with no live trial', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ data: [stale], error: null });
    expect(await liveTrialDateToday(fetchPage, NOW)).toBeNull();
  });

  it('reports a page failure', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ data: null, error: { message: 'down' } });
    expect(await liveTrialDateToday(fetchPage, NOW)).toEqual({ error: 'down' });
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
