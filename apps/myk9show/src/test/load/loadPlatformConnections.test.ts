import { describe, expect, it } from 'vitest';
import {
  connectionSeries,
  parseApiPoolMax,
  parseConnectionSources,
  renderConnectionSources,
} from './loadPlatformConnections';
import { parseConnectionActivity } from './loadPlatformDatabase';

describe('connections by source (MYK9-3608)', () => {
  it('reads the sources from the probe row, even when a name holds the separator', () => {
    const activity = parseConnectionActivity(
      '12|2|1|{ "authenticator / postgrest" : 9, "app|x / y" : 3 }\n'
    );

    expect(activity).toEqual({
      connections: 12,
      active: 2,
      waiting: 1,
      bySource: { 'authenticator / postgrest': 9, 'app|x / y': 3 },
    });
  });

  it('keeps the counts when the sources are unreadable', () => {
    expect(parseConnectionActivity('12|2|1|{"a": "many"}')).toEqual({
      connections: 12,
      active: 2,
      waiting: 1,
    });
    expect(parseConnectionSources('')).toBeUndefined();
    expect(parseConnectionSources('[1]')).toBeUndefined();
  });

  it('keeps one sample every 15 s from the 2 s probe', () => {
    const series = connectionSeries();
    for (let atMs = 0; atMs <= 60_000; atMs += 2_000) series.observe(atMs, 1, { a: 1 });
    series.observe(100_000, 1, undefined);

    expect(series.samples().map(sample => sample.atMs)).toEqual([
      0, 14_000, 28_000, 42_000, 56_000,
    ]);
  });

  it('reads the API pool limit only from its own gauge', () => {
    expect(parseApiPoolMax('pgrst_db_pool_max{supabase_project_ref="x"} 10\n')).toBe(10);
    expect(parseApiPoolMax('a 1\npgrst_db_pool_max 30.0 1712000000000\n')).toBe(30);
    expect(parseApiPoolMax('pgrst_db_pool_waiting 3\n# pgrst_db_pool_max 5\n')).toBeUndefined();
  });

  it('reports each source peak and says when the limit was not reported', () => {
    const text = renderConnectionSources(
      [
        { atMs: 0, total: 3, bySource: { api: 1, realtime: 2 } },
        { atMs: 15_000, total: 31, bySource: { api: 30, realtime: 1 } },
      ],
      undefined
    );

    expect(text).toContain('not reported by the Metrics API');
    expect(text).toContain('api: 30; realtime: 2');
  });
});
