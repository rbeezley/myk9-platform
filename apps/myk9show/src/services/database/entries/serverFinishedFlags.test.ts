import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  result: { data: [] as Array<{ id: string }> | null, error: null as unknown },
  calls: [] as Array<[string, unknown[]]>,
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      state.calls.push(['from', [table]]);
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'in', 'filter', 'order', 'lt']) {
        chain[method] = (...args: unknown[]) => {
          state.calls.push([method, args]);
          return chain;
        };
      }
      chain.range = () => Promise.resolve(state.result);
      return chain;
    },
  },
}));

import { stampServerFinishedFlags, withServerFinishedFlags } from './serverFinishedFlags';

const rows = [
  { id: 'e1', show_id: 'show-1' },
  { id: 'e2', show_id: 'show-1' },
];

describe('stampServerFinishedFlags (MYK9-2786)', () => {
  beforeEach(() => {
    state.result = { data: [], error: null };
    state.calls = [];
  });

  it("stamps the server's finished entries, asking the view for those shows' finished ids", async () => {
    state.result = { data: [{ id: 'e2' }], error: null };
    expect(await stampServerFinishedFlags(rows)).toEqual([
      { id: 'e1', show_id: 'show-1' },
      { id: 'e2', show_id: 'show-1', is_finished: true },
    ]);
    expect(state.calls.slice(0, 4)).toEqual([
      ['from', ['view_authenticated_entry_results']],
      ['select', ['id']],
      ['in', ['show_id', ['show-1']]],
      ['filter', ['is_finished', 'eq', true]],
    ]);
  });

  it('marks nothing finished when the lookup errors, as before the column exists', async () => {
    state.result = { data: null, error: { message: 'column does not exist' } };
    expect(await stampServerFinishedFlags(rows)).toEqual(rows);
  });

  it('wraps a { data, error } read and leaves an empty one untouched', async () => {
    state.result = { data: [{ id: 'e1' }], error: null };
    const stamped = await withServerFinishedFlags(Promise.resolve({ data: rows, error: null }));
    expect(stamped.data?.[0]).toEqual({ id: 'e1', show_id: 'show-1', is_finished: true });
    const empty = await withServerFinishedFlags(Promise.resolve({ data: [], error: null }));
    expect(empty).toEqual({ data: [], error: null });
    expect(state.calls.filter(([name]) => name === 'from')).toHaveLength(1);
  });
});
