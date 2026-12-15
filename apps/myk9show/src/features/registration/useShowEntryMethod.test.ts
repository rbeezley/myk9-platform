import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getShowById, pullShowById, rpc } = vi.hoisted(() => ({
  getShowById: vi.fn(),
  pullShowById: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { getShowById, pullShowById },
}));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import {
  fetchShowEntryMethod,
  offlineShowPhase,
  refreshReplicatedShowPhase,
  rememberShowPhase,
} from './useShowEntryMethod';

describe('offlineShowPhase (MYK9-3072)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    pullShowById.mockResolvedValue(null);
  });

  it('refuses a draw show the replicated row says has not drawn, on a device never told', async () => {
    getShowById.mockResolvedValue({ entryMethod: 'random_draw', entryDrawRanAt: null });
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });

  it('keeps a confirmed draw answer while the replicated copy is behind', async () => {
    rememberShowPhase('s1', 'random_draw');
    getShowById.mockResolvedValue({ entryMethod: 'first_received' });
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
    getShowById.mockResolvedValue({});
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
    getShowById.mockRejectedValue(new Error('idb'));
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });

  it('lets a replicated record of the draw outrank an older answer', async () => {
    rememberShowPhase('s1', 'random_draw');
    getShowById.mockResolvedValue({ entryMethod: 'random_draw', entryDrawRanAt: '2026-12-15' });
    await expect(offlineShowPhase('s1')).resolves.toBe('first_received');
  });

  it('is unknown when neither source knows the show', async () => {
    getShowById.mockResolvedValue(null);
    await expect(offlineShowPhase('s1')).resolves.toBeNull();
  });

  it('remembers every confirmed server answer', async () => {
    rpc.mockResolvedValue({ data: 'random_draw', error: null });
    await fetchShowEntryMethod('s1');
    getShowById.mockResolvedValue(null);
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });

  it('remembers what a method save or draw told this device, and pulls the row', async () => {
    refreshReplicatedShowPhase('s1', 'random_draw');
    expect(pullShowById).toHaveBeenCalledWith('s1');
    getShowById.mockResolvedValue(null);
    await expect(offlineShowPhase('s1')).resolves.toBe('random_draw');
  });
});
