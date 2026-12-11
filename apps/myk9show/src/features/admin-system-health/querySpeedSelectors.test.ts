import { describe, it, expect } from 'vitest';
import {
  buildIntervals,
  buildQuerySpeedView,
  formatChange,
  formatMs,
  snapshotAgeHours,
  snapshotCount,
  type QuerySpeedRow,
} from './querySpeedSelectors';

const row = (
  night: number,
  calls: number,
  totalMs: number,
  over: Partial<QuerySpeedRow> = {}
): QuerySpeedRow => ({
  queryid: 'q1',
  userid: 10,
  toplevel: true,
  captured_at: `2026-12-${String(night).padStart(2, '0')}T06:50:00Z`,
  label: 'Sync read: armbands (ids only)',
  calls,
  total_exec_time_ms: totalMs,
  stats_since: '2026-11-25T03:00:00Z',
  ...over,
});

describe('buildIntervals', () => {
  it('uses the difference between nights, not the lifetime mean', () => {
    const out = buildIntervals([row(1, 100, 30000), row(2, 200, 40000)]);
    expect(out).toHaveLength(1);
    expect(out[0].meanMs).toBe(100);
    expect(out[0].calls).toBe(100);
  });

  it('skips a pair whose counter entry was recreated or ran backwards', () => {
    expect(
      buildIntervals([
        row(1, 500, 90000),
        row(2, 600, 91000, { stats_since: '2026-12-02T00:00:00Z' }),
      ])
    ).toEqual([]);
    expect(buildIntervals([row(1, 500, 90000), row(2, 400, 95000)])).toEqual([]);
    expect(buildIntervals([row(1, 500, 90000), row(2, 500, 90000)])).toEqual([]);
  });

  it('never subtracts counters of different roles or nesting levels, then combines them', () => {
    const out = buildIntervals([
      row(1, 100, 10000, { userid: 10 }),
      row(1, 5000, 5000, { userid: 20 }),
      row(2, 200, 20000, { userid: 10 }), // +100 calls, +10000 ms
      row(2, 5100, 6000, { userid: 20 }), // +100 calls, +1000 ms
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].calls).toBe(200);
    expect(out[0].meanMs).toBe(55);
  });

  it('orders by time whatever the input order', () => {
    const out = buildIntervals([row(3, 300, 30000), row(1, 100, 20000), row(2, 200, 25000)]);
    expect(out.map(i => i.meanMs)).toEqual([50, 50]);
  });
});

describe('buildQuerySpeedView', () => {
  const nights = [
    row(1, 0, 0),
    row(2, 100, 40000), // 400 ms
    row(3, 200, 80000), // 400 ms
    row(4, 300, 85000), // 50 ms
  ];

  it('flags a fix as faster against the nights before', () => {
    const [s] = buildQuerySpeedView(nights).rows;
    expect(s.latestMeanMs).toBe(50);
    expect(s.baselineMeanMs).toBe(400);
    expect(s.changeFraction).toBeCloseTo(-0.875);
    expect(s.trend).toBe('faster');
    expect(s.series).toEqual([400, 400, 50]);
    expect(s.label).toBe('Sync read: armbands (ids only)');
  });

  it('flags slower and steady', () => {
    expect(buildQuerySpeedView([...nights.slice(0, 3), row(4, 300, 160000)]).rows[0].trend).toBe(
      'slower'
    );
    expect(buildQuerySpeedView([...nights.slice(0, 3), row(4, 300, 120500)]).rows[0].trend).toBe(
      'steady'
    );
  });

  it('does not call a trend on too few calls or without a baseline', () => {
    expect(buildQuerySpeedView([row(1, 0, 0), row(2, 100, 5000)]).rows[0].trend).toBe('new');
    expect(buildQuerySpeedView([...nights.slice(0, 3), row(4, 210, 80100)]).rows[0].trend).toBe(
      'new'
    );
  });

  it('never shows an older night as last night: a query missing from the latest snapshot is counted, not shown', () => {
    const other = [row(1, 0, 0, { queryid: 'q2' }), row(2, 100, 5000, { queryid: 'q2' })];
    const view = buildQuerySpeedView([...nights, ...other]);
    expect(view.rows.map(r => r.queryid)).toEqual(['q1']);
    expect(view.missingCount).toBe(1);
  });

  it('treats a gap longer than a night as no night, and keeps the baseline within a week', () => {
    const gap = [
      row(1, 0, 0),
      row(2, 100, 40000),
      row(9, 200, 50000), // 7 days later: not a night
      row(10, 300, 55000), // 50 ms latest
      row(11, 400, 60000),
    ];
    const [s] = buildQuerySpeedView(gap).rows;
    expect(s.latestMeanMs).toBe(50);
    // Night 1->2 ended 8 days before the latest night began (day 10): outside the 7-day baseline.
    expect(s.baselineMeanMs).toBe(50);
    const stale = buildQuerySpeedView([row(1, 0, 0), row(2, 100, 40000), row(9, 200, 50000)]);
    expect(stale.rows).toEqual([]);
  });

  it('reports the age of the newest snapshot', () => {
    const view = buildQuerySpeedView(nights);
    expect(snapshotAgeHours(view, new Date('2026-12-05T06:50:00Z'))).toBe(24);
    expect(snapshotAgeHours(buildQuerySpeedView([]), new Date())).toBeNull();
  });

  it('ranks by the time the latest night used and caps at 12', () => {
    const many = Array.from({ length: 15 }, (_, i) => [
      row(1, 0, 0, { queryid: `q${i}` }),
      row(2, 100, (i + 1) * 1000, { queryid: `q${i}` }),
    ]).flat();
    const out = buildQuerySpeedView(many).rows;
    expect(out).toHaveLength(12);
    expect(out[0].queryid).toBe('q14');
  });

  it('counts distinct snapshots', () => {
    expect(snapshotCount(nights)).toBe(4);
    expect(snapshotCount([])).toBe(0);
  });
});

describe('formatting', () => {
  it('formats milliseconds and changes', () => {
    expect(formatMs(370.6)).toBe('371 ms');
    expect(formatMs(7.34)).toBe('7.3 ms');
    expect(formatChange(-0.875)).toBe('↓ 88%');
    expect(formatChange(0.31)).toBe('↑ 31%');
  });
});
