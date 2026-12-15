import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getReplicatedRow, pullShowById, rpc } = vi.hoisted(() => ({
  getReplicatedRow: vi.fn(),
  pullShowById: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { getReplicatedRow, pullShowById },
}));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import {
  fetchShowEntryMethod,
  offlineShowPhase,
  refreshReplicatedShowPhase,
  rememberShowPhase,
} from './useShowEntryMethod';

const row = (data: object, lastSyncedAt: number) => ({ data, lastSyncedAt });

describe('offlineShowPhase (MYK9-3072)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    pullShowById.mockResolvedValue(null);
  });
  afterEach(() => vi.useRealTimers());

  it('refuses a draw show the replicated row says has not drawn, on a device never told', async () => {
    getReplicatedRow.mockResolvedValue(
      row({ entryMethod: 'random_draw', entryDrawRanAt: null }, 5)
    );
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });

  it('keeps a newer draw answer over an older replicated copy', async () => {
    rememberShowPhase('s1', 'random_draw'); // at 1000
    getReplicatedRow.mockResolvedValue(row({ entryMethod: 'first_received' }, 500));
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
    getReplicatedRow.mockResolvedValue(row({}, 5_000));
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
    getReplicatedRow.mockRejectedValue(new Error('idb'));
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });

  it('lets a later sync of a method switched back win over an older draw answer', async () => {
    rememberShowPhase('s1', 'random_draw'); // at 1000
    getReplicatedRow.mockResolvedValue(row({ entryMethod: 'first_received' }, 2_000));
    await expect(offlineShowPhase('s1')).resolves.toBe('first_received');
  });

  it('lets a newer "draw ran" answer win over an older pre-draw copy', async () => {
    getReplicatedRow.mockResolvedValue(
      row({ entryMethod: 'random_draw', entryDrawRanAt: null }, 500)
    );
    rememberShowPhase('s1', 'first_received'); // at 1000, from a fresh draw-state read
    await expect(offlineShowPhase('s1')).resolves.toBe('first_received');
  });

  it('lets a replicated record of the draw outrank any answer', async () => {
    rememberShowPhase('s1', 'random_draw');
    getReplicatedRow.mockResolvedValue(
      row({ entryMethod: 'random_draw', entryDrawRanAt: '2026-12-15' }, 1)
    );
    await expect(offlineShowPhase('s1')).resolves.toBe('first_received');
  });

  it('is unknown when neither source knows the show', async () => {
    getReplicatedRow.mockResolvedValue(null);
    await expect(offlineShowPhase('s1')).resolves.toBeNull();
  });

  it('reads an answer stored before answers were dated as the oldest', async () => {
    window.localStorage.setItem('myk9.showEntryPhase.s1', 'random_draw');
    getReplicatedRow.mockResolvedValue(row({ entryMethod: 'first_received' }, 1));
    await expect(offlineShowPhase('s1')).resolves.toBe('first_received');
  });

  it('remembers every fresh server answer', async () => {
    rpc.mockResolvedValue({ data: 'random_draw', error: null });
    await fetchShowEntryMethod('s1');
    getReplicatedRow.mockResolvedValue(null);
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });

  it('remembers what a method save or draw told this device, and pulls the row', async () => {
    refreshReplicatedShowPhase('s1', 'random_draw');
    expect(pullShowById).toHaveBeenCalledWith('s1');
    getReplicatedRow.mockResolvedValue(null);
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });
});
