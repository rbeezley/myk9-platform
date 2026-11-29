/**
 * MYK9-2593: while one entry's score is unconfirmed, a sync write to ANOTHER
 * entry must not cost a server read. Only this entry's row re-checks at once;
 * the backoff timer keeps re-checking an unconfirmed score regardless.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable.mapper';
import { useScoreSaveState } from './useScoreSaveState';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getEntryById: vi.fn(),
    getScoreUploadState: vi.fn(),
    readScoreFromServer: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
  },
}));

const mine = {
  id: 'entry-1',
  resultStatus: 'qualified',
  searchTimeSeconds: 30,
  totalFaults: 0,
  scoringCompletedAt: '2026-06-01T12:00:00.000Z',
  updated_at: '2026-06-01T12:00:01.000Z',
} as unknown as ReplicatedEntry;
const other = {
  id: 'entry-2',
  updated_at: '2026-06-01T12:05:00.000Z',
} as unknown as ReplicatedEntry;

function deliver(rows: ReplicatedEntry[]) {
  const callback = vi.mocked(replicatedEntriesTable.subscribe).mock.calls[0]?.[0];
  if (!callback) throw new Error('hook did not subscribe');
  return act(async () => {
    callback(rows);
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('useScoreSaveState subscription (MYK9-2593)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(replicatedEntriesTable.getEntryById).mockResolvedValue(mine);
    vi.mocked(replicatedEntriesTable.getScoreUploadState).mockResolvedValue('pending');
    vi.mocked(replicatedEntriesTable.readScoreFromServer).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function mount() {
    const hook = renderHook(() => useScoreSaveState('entry-1'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    return hook;
  }

  it('a change to a different entry does not call readScoreFromServer; this entry does', async () => {
    const { unmount } = await mount();
    await deliver([mine, other]); // baseline row
    const read = vi.mocked(replicatedEntriesTable.readScoreFromServer);
    const before = read.mock.calls.length;

    await deliver([mine, { ...other, updated_at: '2026-06-01T12:06:00.000Z' }]);
    expect(read.mock.calls.length).toBe(before);

    await deliver([{ ...mine, updated_at: '2026-06-01T12:07:00.000Z' }, other]);
    expect(read.mock.calls.length).toBe(before + 1);
    unmount();
  });

  it('a change to this entry re-reads the fresh row, not the cached one', async () => {
    const { unmount } = await mount();
    await deliver([mine]);
    vi.mocked(replicatedEntriesTable.getEntryById).mockClear();

    await deliver([{ ...mine, totalFaults: 1 } as ReplicatedEntry]);
    expect(replicatedEntriesTable.getEntryById).toHaveBeenCalledWith('entry-1');
    unmount();
  });

  it('a notification without this entry does not re-check', async () => {
    const { unmount } = await mount();
    const read = vi.mocked(replicatedEntriesTable.readScoreFromServer);
    const before = read.mock.calls.length;
    await deliver([other]);
    expect(read.mock.calls.length).toBe(before);
    unmount();
  });

  it('a score that stays unconfirmed is still re-checked by the backoff timer', async () => {
    const { unmount } = await mount();
    const read = vi.mocked(replicatedEntriesTable.readScoreFromServer);
    const before = read.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(read.mock.calls.length).toBe(before + 1);
    unmount();
  });
});
