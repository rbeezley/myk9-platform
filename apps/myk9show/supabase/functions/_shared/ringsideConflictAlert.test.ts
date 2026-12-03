import { describe, expect, it, vi } from 'vitest';

import {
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
    ...overrides,
  };
}

function harness(live: boolean | { error: string } = true, resolved = 1) {
  const raiseAlert = vi.fn().mockResolvedValue(undefined);
  const resolveAlert = vi.fn().mockResolvedValue(resolved);
  const hasShowDayToday = vi.fn().mockResolvedValue(live);
  return {
    raiseAlert,
    resolveAlert,
    hasShowDayToday,
    run: (checks: SnapshotCheck[]) =>
      runRingsideConflictAlert(checks, { hasShowDayToday, raiseAlert, resolveAlert }),
  };
}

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
