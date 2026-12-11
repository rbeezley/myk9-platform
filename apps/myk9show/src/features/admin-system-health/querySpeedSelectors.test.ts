import { describe, it, expect } from 'vitest';
import {
  buildIntervals,
  formatChange,
  formatMs,
  labelForQuery,
  snapshotCount,
  summarizeQuerySpeed,
  type QuerySpeedRow,
} from './querySpeedSelectors';

const row = (
  night: number,
  calls: number,
  totalMs: number,
  over: Partial<QuerySpeedRow> = {}
): QuerySpeedRow => ({
  queryid: 'q1',
  captured_at: `2026-12-${String(night).padStart(2, '0')}T06:50:00Z`,
  query_text: 'WITH pgrst_source AS ( SELECT "public"."armbands"."id" FROM "public"."armbands" )',
  calls,
  total_exec_time_ms: totalMs,
  stats_reset: '2026-11-25T03:00:00Z',
  ...over,
});

describe('buildIntervals', () => {
  it('uses the difference between nights, not the lifetime mean', () => {
    // Lifetime mean on night 2 is still 200 ms (40000/200); the night itself averaged 100 ms.
    const out = buildIntervals([row(1, 100, 30000), row(2, 200, 40000)]);
    expect(out).toHaveLength(1);
    expect(out[0].meanMs).toBe(100);
    expect(out[0].calls).toBe(100);
  });

  it('skips a pair that straddles a stats reset or runs backwards', () => {
    const reset = buildIntervals([
      row(1, 500, 90000),
      row(2, 20, 100, { stats_reset: '2026-12-02T00:00:00Z' }),
    ]);
    expect(reset).toEqual([]);
    expect(buildIntervals([row(1, 500, 90000), row(2, 400, 95000)])).toEqual([]);
    expect(buildIntervals([row(1, 500, 90000), row(2, 500, 90000)])).toEqual([]);
  });

  it('orders by time whatever the input order', () => {
    const out = buildIntervals([row(3, 300, 30000), row(1, 100, 20000), row(2, 200, 25000)]);
    expect(out.map(i => i.meanMs)).toEqual([50, 50]);
  });
});

describe('summarizeQuerySpeed', () => {
  const nights = [
    row(1, 0, 0),
    row(2, 100, 40000), // 400 ms
    row(3, 200, 80000), // 400 ms
    row(4, 300, 85000), // 50 ms
  ];

  it('flags a fix as faster against the earlier nights', () => {
    const [s] = summarizeQuerySpeed(nights);
    expect(s.latestMeanMs).toBe(50);
    expect(s.baselineMeanMs).toBe(400);
    expect(s.changeFraction).toBeCloseTo(-0.875);
    expect(s.trend).toBe('faster');
    expect(s.series).toEqual([400, 400, 50]);
    expect(s.label).toBe('Sync read: armbands (ids only)');
  });

  it('flags slower and steady', () => {
    expect(summarizeQuerySpeed([...nights.slice(0, 3), row(4, 300, 160000)])[0].trend).toBe(
      'slower'
    );
    expect(summarizeQuerySpeed([...nights.slice(0, 3), row(4, 300, 120500)])[0].trend).toBe(
      'steady'
    );
  });

  it('does not call a trend on too few calls or without a baseline', () => {
    expect(summarizeQuerySpeed([row(1, 0, 0), row(2, 100, 5000)])[0].trend).toBe('new');
    const thin = [...nights.slice(0, 3), row(4, 210, 80100)];
    expect(summarizeQuerySpeed(thin)[0].trend).toBe('new');
  });

  it('ranks by the time the latest night used and caps at 12', () => {
    const many = Array.from({ length: 15 }, (_, i) => [
      row(1, 0, 0, { queryid: `q${i}` }),
      row(2, 100, (i + 1) * 1000, { queryid: `q${i}` }),
    ]).flat();
    const out = summarizeQuerySpeed(many);
    expect(out).toHaveLength(12);
    expect(out[0].queryid).toBe('q14');
  });

  it('counts distinct snapshots', () => {
    expect(snapshotCount(nights)).toBe(4);
    expect(snapshotCount([])).toBe(0);
  });
});

describe('labels and formatting', () => {
  it('names the usual query shapes', () => {
    expect(labelForQuery('SELECT wal->>$5 as type FROM realtime.list_changes')).toBe(
      'Realtime change feed'
    );
    expect(
      labelForQuery(
        'WITH pgrst_source AS (SELECT "public"."class_results_push_health"() pgrst_scalar) pgrst_call'
      )
    ).toBe('Function class_results_push_health');
    expect(
      labelForQuery(
        'WITH pgrst_source AS ( SELECT "public"."armbands"."id" FROM "public"."armbands" )'
      )
    ).toBe('Sync read: armbands (ids only)');
    expect(
      labelForQuery(
        'WITH pgrst_source AS ( SELECT "public"."armbands".* FROM "public"."armbands" )'
      )
    ).toBe('Sync read: armbands (full rows)');
    expect(labelForQuery('select 1 from something_else')).toBe('select 1 from something_else');
    expect(labelForQuery('x'.repeat(100))).toHaveLength(60);
  });

  it('formats milliseconds and changes', () => {
    expect(formatMs(370.6)).toBe('371 ms');
    expect(formatMs(7.34)).toBe('7.3 ms');
    expect(formatChange(-0.875)).toBe('↓ 88%');
    expect(formatChange(0.31)).toBe('↑ 31%');
  });
});
