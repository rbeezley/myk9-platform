import { describe, it, expect } from 'vitest';
import {
  buildQuerySpeedView,
  formatChange,
  formatMs,
  snapshotAgeHours,
  snapshotCount,
  type QuerySpeedRow,
} from './querySpeedSelectors';

/** One counter's row for a night: `calls`/`totalMs` are the change since the previous snapshot. */
const row = (
  night: number,
  calls: number | null,
  totalMs: number | null,
  over: Partial<QuerySpeedRow> = {}
): QuerySpeedRow => ({
  queryid: 'q1',
  captured_at: `2026-12-${String(night).padStart(2, '0')}T06:50:00Z`,
  label: 'Sync read: armbands (ids only)',
  delta_calls: calls,
  delta_total_ms: totalMs,
  ...over,
});

describe('buildQuerySpeedView', () => {
  const nights = [
    row(1, null, null), // first snapshot: no delta yet
    row(2, 100, 40000), // 400 ms
    row(3, 100, 40000), // 400 ms
    row(4, 100, 5000), // 50 ms
  ];

  it('flags a fix as faster against the nights before', () => {
    const [s] = buildQuerySpeedView(nights).rows;
    expect(s.latestMeanMs).toBe(50);
    expect(s.latestCalls).toBe(100);
    expect(s.baselineMeanMs).toBe(400);
    expect(s.changeFraction).toBeCloseTo(-0.875);
    expect(s.trend).toBe('faster');
    expect(s.series).toEqual([400, 400, 50]);
    expect(s.label).toBe('Sync read: armbands (ids only)');
  });

  it('flags slower and steady', () => {
    expect(buildQuerySpeedView([...nights.slice(0, 3), row(4, 100, 80000)]).rows[0].trend).toBe(
      'slower'
    );
    expect(buildQuerySpeedView([...nights.slice(0, 3), row(4, 100, 41000)]).rows[0].trend).toBe(
      'steady'
    );
  });

  it('does not call a trend on too few calls or without a baseline', () => {
    expect(buildQuerySpeedView([row(1, null, null), row(2, 100, 5000)]).rows[0].trend).toBe('new');
    expect(buildQuerySpeedView([...nights.slice(0, 3), row(4, 10, 100)]).rows[0].trend).toBe('new');
  });

  it('adds up all counters of a query for a night', () => {
    const two = [
      row(1, null, null),
      row(1, null, null, { label: 'x' }),
      row(2, 100, 10000),
      row(2, 100, 1000),
    ];
    const [s] = buildQuerySpeedView(two).rows;
    expect(s.latestCalls).toBe(200);
    expect(s.latestMeanMs).toBe(55);
  });

  it('ignores a night in which any counter had an unknown delta', () => {
    const view = buildQuerySpeedView([
      row(1, null, null),
      row(2, 100, 40000),
      row(2, null, null), // a counter whose entry was recreated: the night is incomplete
    ]);
    expect(view.rows).toEqual([]);
    expect(view.missingCount).toBe(1);
  });

  it('never shows an older night as last night: a query without one at the newest snapshot is counted', () => {
    const other = [row(1, null, null, { queryid: 'q2' }), row(2, 100, 5000, { queryid: 'q2' })];
    const view = buildQuerySpeedView([...nights, ...other]);
    expect(view.rows.map(r => r.queryid)).toEqual(['q1']);
    expect(view.missingCount).toBe(1);
  });

  it('keeps the baseline within the week before the latest snapshot', () => {
    const [s] = buildQuerySpeedView([
      row(1, null, null),
      row(2, 100, 90000), // 900 ms, 9 days before the latest: outside the week
      row(10, 100, 40000), // 400 ms
      row(11, 100, 5000), // 50 ms latest
    ]).rows;
    expect(s.baselineMeanMs).toBe(400);
  });

  it('reports the age of the newest snapshot', () => {
    const view = buildQuerySpeedView(nights);
    expect(snapshotAgeHours(view, new Date('2026-12-05T06:50:00Z'))).toBe(24);
    expect(snapshotAgeHours(buildQuerySpeedView([]), new Date())).toBeNull();
  });

  it('ranks by the time the latest night used and caps at 12', () => {
    const many = Array.from({ length: 15 }, (_, i) => [
      row(1, null, null, { queryid: `q${i}` }),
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
