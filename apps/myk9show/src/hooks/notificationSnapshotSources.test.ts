import { describe, it, expect, vi, beforeEach } from 'vitest';

const chain = vi.hoisted(() => {
  const inFn = vi.fn();
  const select = vi.fn(() => ({ in: inFn }));
  const from = vi.fn(() => ({ select }));
  return { inFn, select, from };
});

vi.mock('@/lib/supabase', () => ({ supabase: { from: chain.from } }));

import {
  fetchClassRowsById,
  fetchClassSnapshot,
  fetchEntryRowsByClass,
} from './notificationSnapshotSources';

describe('fetchEntryRowsByClass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chain.inFn.mockResolvedValue({ data: [{ id: 'e1' }], error: null });
  });

  it('selects the run-queue columns from the authenticated results view, filtered by class', async () => {
    const rows = await fetchEntryRowsByClass(['c1', 'c2']);

    expect(chain.from).toHaveBeenCalledWith('view_authenticated_entry_results');
    const columns = (chain.select.mock.calls[0] as unknown as [string])[0]
      .split(',')
      .map(column => column.trim());
    expect(columns).toEqual(
      expect.arrayContaining([
        'run_order',
        'entry_status',
        'is_in_ring',
        'deleted_at',
        'awaiting_registration_number',
      ])
    );
    expect(chain.inFn).toHaveBeenCalledWith('class_id', ['c1', 'c2']);
    expect(rows).toEqual([{ id: 'e1' }]);
  });

  it('throws the query error', async () => {
    chain.inFn.mockResolvedValue({ data: null, error: new Error('boom') });
    await expect(fetchEntryRowsByClass(['c1'])).rejects.toThrow('boom');
  });

  // MYK9-2786: the finished flag keeps another exhibitor's absent dog out of the count.
  it('asks for is_finished, and repeats without it on a database that predates the column', async () => {
    chain.inFn
      .mockResolvedValueOnce({ data: null, error: { code: '42703', message: 'no column' } })
      .mockResolvedValueOnce({ data: [{ id: 'e2' }], error: null });

    const rows = await fetchEntryRowsByClass(['c1']);

    const selects = (chain.select.mock.calls as unknown as Array<[string]>).map(([cols]) =>
      cols.split(',').map(column => column.trim())
    );
    expect(selects[0]).toContain('is_finished');
    expect(selects[1]).not.toContain('is_finished');
    expect(selects[1]).toContain('awaiting_registration_number');
    expect(rows).toEqual([{ id: 'e2' }]);
  });
});

describe('class-scoped reads (MYK9-3205)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads class rows by id, not by show', async () => {
    chain.inFn.mockResolvedValue({ data: [{ id: 'c1' }], error: null });
    await fetchClassRowsById(['c1']);
    expect(chain.from).toHaveBeenCalledWith('classes');
    expect(chain.inFn).toHaveBeenCalledWith('id', ['c1']);
  });

  it('reads entries only for the classes that came back, and none when none did', async () => {
    chain.inFn.mockResolvedValueOnce({ data: [{ id: 'c1' }], error: null });
    chain.inFn.mockResolvedValueOnce({ data: [{ id: 'e1' }], error: null });
    const snapshot = await fetchClassSnapshot(['c1', 'gone']);
    expect(snapshot.entries).toEqual([{ id: 'e1' }]);
    expect(chain.inFn).toHaveBeenLastCalledWith('class_id', ['c1']);

    chain.inFn.mockReset();
    chain.inFn.mockResolvedValue({ data: [], error: null });
    expect(await fetchClassSnapshot(['gone'])).toEqual({ entries: [], classes: [] });
    expect(chain.inFn).toHaveBeenCalledTimes(1);
  });
});
