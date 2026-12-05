import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseError } from '../databaseError';
import { getEntriesByShow } from './reads';
import { normalizeCanonicalEntry } from '@/hooks/useShowEntriesForUser';
import { ownEntryQueueState } from '@/utils/showEntryRunQueue';

const mocks = vi.hoisted(() => ({ read: vi.fn(), from: vi.fn() }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { sync: vi.fn().mockResolvedValue({ success: true }) },
}));
vi.mock('../_shared/read-shape', async importOriginal => ({
  ...(await importOriginal<typeof import('../_shared/read-shape')>()),
  readWithReplicationFallback: mocks.read,
}));
vi.mock('../supabaseClient', () => ({
  supabase: { from: mocks.from },
  createDatabaseError,
  logQuery: vi.fn(),
}));

const entry = {
  id: 'entry-1',
  show_id: 'show-1',
  is_scored: true,
  result_status: null,
  search_time_seconds: null,
  final_placement: null,
  registrationData: { pendingEdit: true },
};

function view(rows: Record<string, unknown>[], error: unknown = null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: rows, error }),
  };
  mocks.from.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue({ data: [entry], error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getEntriesByShow released result hydration', () => {
  it('reads released Q/time from the authenticated view while retaining entry identity', async () => {
    const query = view([
      {
        id: entry.id,
        result_status: 'qualified',
        search_time_seconds: 38.5,
        final_placement: null,
        show_id: 'must-not-overwrite',
      },
    ]);
    const { data } = await getEntriesByShow('show-1');
    expect(mocks.from).toHaveBeenCalledWith('view_authenticated_entry_results');
    expect(query.eq).toHaveBeenCalledWith('show_id', 'show-1');
    expect(query.in).toHaveBeenCalledWith('id', ['entry-1']);
    expect(data[0]).toMatchObject({
      ...entry,
      result_status: 'qualified',
      search_time_seconds: 38.5,
    });
  });

  it('keeps null visibility fields and never resurrects an entry missing from the canonical read', async () => {
    view([
      {
        id: entry.id,
        result_status: 'qualified',
        final_placement: null,
        search_time_seconds: null,
      },
      { id: 'deleted-entry', result_status: 'qualified' },
    ]);
    const { data } = await getEntriesByShow('show-1');
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      result_status: 'qualified',
      search_time_seconds: null,
      final_placement: null,
    });
  });

  it.each(['error', 'throw'])(
    'keeps offline entries and masks raw scores on view %s',
    async failure => {
      mocks.read.mockResolvedValue({
        data: [{ ...entry, result_status: 'qualified', final_placement: 1 }],
        error: null,
      });
      const query = view([], new Error('unavailable'));
      if (failure === 'throw') query.range.mockRejectedValue(new Error('offline'));
      const { data, error, resultsReadComplete } = await getEntriesByShow('show-1');
      expect(error).toBeNull();
      expect(resultsReadComplete).toBe(false);
      expect(data[0]).toMatchObject({ id: entry.id, result_status: null, final_placement: null });
    }
  );

  it('does not fetch results for an unscored show', async () => {
    mocks.read.mockResolvedValue({ data: [{ ...entry, is_scored: false }], error: null });
    await getEntriesByShow('show-1');
    expect(mocks.from).not.toHaveBeenCalled();
  });

  // MYK9-2772 (Codex round 1): an unscored final result takes the dog out of line, so it is read
  // through the view too, not cleared with the scored columns.
  it('reads an unscored absent result through the view beside a scored dog, through to the queue', async () => {
    const scored = { ...entry, entry_status: 'confirmed', class_id: 'class-1', dog_id: 'dog-1' };
    const absent = {
      ...scored,
      id: 'entry-absent',
      is_scored: false,
      result_status: 'absent',
      dog_id: 'dog-2',
      run_order: 4,
    };
    const waiting = { ...absent, id: 'entry-waiting', result_status: 'pending', dog_id: 'dog-3' };
    mocks.read.mockResolvedValue({ data: [scored, absent, waiting], error: null });
    const query = view([
      { id: entry.id, result_status: 'qualified' },
      { id: absent.id, result_status: 'absent' },
    ]);
    const { data, resultsReadComplete } = await getEntriesByShow('show-1');
    expect(query.in).toHaveBeenCalledWith('id', ['entry-1', 'entry-absent']);
    expect(resultsReadComplete).toBe(true);
    const states = data.map(row => {
      const shown = normalizeCanonicalEntry(row as Record<string, unknown>);
      return shown ? ownEntryQueueState(shown)?.kind : undefined;
    });
    expect(states).toEqual(['done', 'absent', 'waiting-unknown']);
  });

  it('reads results through the view for fallback rows that carry no result column', async () => {
    const fallbackRow: Record<string, unknown> = { ...entry, is_scored: false };
    delete fallbackRow.result_status;
    mocks.read.mockResolvedValue({ data: [fallbackRow], error: null });
    view([{ id: entry.id, result_status: 'excused' }]);
    const { data } = await getEntriesByShow('show-1');
    expect(data[0]).toMatchObject({ id: entry.id, result_status: 'excused' });
  });

  it('bounds ID batches so large shows do not lose released results to response limits', async () => {
    const rows = Array.from({ length: 101 }, (_, index) => ({ ...entry, id: `entry-${index}` }));
    mocks.read.mockResolvedValue({ data: rows, error: null });
    const query = view([]);
    query.range.mockResolvedValueOnce({
      data: rows.slice(0, 100).map(row => ({ ...row, result_status: 'qualified' })),
      error: null,
    });
    query.range.mockResolvedValueOnce({
      data: [{ ...rows[100], result_status: 'qualified' }],
      error: null,
    });
    const { data } = await getEntriesByShow('show-1');
    expect(query.in).toHaveBeenCalledTimes(2);
    expect(query.range).toHaveBeenNthCalledWith(1, 0, 99);
    expect(query.range).toHaveBeenNthCalledWith(2, 0, 0);
    expect(data[100]).toMatchObject({ id: 'entry-100', result_status: 'qualified' });
  });
  it('clears stale previously released scores after revocation', async () => {
    const stale = {
      ...entry,
      result_status: 'qualified',
      search_time_seconds: 38.5,
      final_placement: 1,
      total_faults: 0,
    };
    mocks.read.mockResolvedValue({ data: [stale], error: null });
    view([stale]);
    expect((await getEntriesByShow('show-1')).data[0]).toMatchObject({ final_placement: 1 });
    view([{ id: entry.id, result_status: null, search_time_seconds: null, final_placement: null }]);
    const result = await getEntriesByShow('show-1');
    expect(result.resultsReadComplete).toBe(true);
    expect(result.data[0]).toMatchObject({
      result_status: null,
      search_time_seconds: null,
      final_placement: null,
      total_faults: null,
    });
    expect(stale.final_placement).toBe(1);
  });

  it('treats an empty projection as a complete no-access read', async () => {
    mocks.read.mockResolvedValue({
      data: [{ ...entry, result_status: 'qualified', final_placement: 1 }],
      error: null,
    });
    view([]);
    const result = await getEntriesByShow('show-1');
    expect(result.resultsReadComplete).toBe(true);
    expect(result.data[0]).toMatchObject({ result_status: null, final_placement: null });
  });

  it('uses one deadline across batches and preserves released partial results on timeout', async () => {
    vi.useFakeTimers();
    const rows = Array.from({ length: 101 }, (_, index) => ({
      ...entry,
      id: `entry-${index}`,
      result_status: 'qualified',
    }));
    mocks.read.mockResolvedValue({ data: rows, error: null });
    const query = view([]);
    query.range.mockImplementationOnce(
      () =>
        new Promise(resolve =>
          setTimeout(() => resolve({ data: rows.slice(0, 100), error: null }), 2000)
        )
    );
    query.range.mockImplementationOnce(() => new Promise(() => {}));
    const completed = vi.fn();
    const pending = getEntriesByShow('show-1').then(completed);
    await vi.advanceTimersByTimeAsync(2999);
    expect(completed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(completed).toHaveBeenCalledWith(expect.objectContaining({ resultsReadComplete: false }));
    expect(completed.mock.calls[0][0].data[0].result_status).toBe('qualified');
    expect(completed.mock.calls[0][0].data[100].result_status).toBeNull();
    expect(query.abortSignal.mock.calls[0][0].aborted).toBe(true);
    expect(query.range).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
