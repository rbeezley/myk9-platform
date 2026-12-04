import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';

const auth = vi.hoisted(() => ({
  listener: undefined as ((event: string, session: unknown) => void) | undefined,
}));
const replication = vi.hoisted(() => ({
  getAllClubs: vi.fn(),
  sync: vi.fn(),
  resetForSignOut: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    auth: {
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        auth.listener = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));
vi.mock('@/services/replication', () => ({ replicatedClubsTable: replication }));
vi.mock('@/services/LoggingService', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), log: vi.fn() },
}));

import { resetClubReadinessForTests, useClubStore } from '@/store/clubStore';
import { useClubAccountReset } from '../useClubAccountReset';

const online = () =>
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });

describe('useClubAccountReset (MYK9-2158)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    online();
    replication.getAllClubs.mockResolvedValue([]);
    replication.sync.mockResolvedValue({ success: true });
    replication.resetForSignOut.mockResolvedValue(undefined);
    resetClubReadinessForTests();
    useClubStore.setState({ clubs: [], clubReadiness: 'loading', error: null });
  });

  it('sign-out empties the saved clubs and reads the replica again', async () => {
    useClubStore.setState({ clubReadiness: 'fresh' });
    renderHook(() => useClubAccountReset());

    auth.listener?.('SIGNED_OUT', null);
    await vi.waitFor(() => expect(replication.resetForSignOut).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(useClubStore.getState().clubReadiness).toBe('loading'));
    expect(replication.getAllClubs).toHaveBeenCalled();
  });

  it('a sign-in as another account syncs the next club read even in a session that was fresh', async () => {
    localStorage.setItem('myk9:clubs:syncPrincipal', 'userA');
    renderHook(() => useClubAccountReset());
    await useClubStore.getState().ensureClubsReady();
    expect(replication.sync).toHaveBeenCalledTimes(1);

    auth.listener?.('SIGNED_IN', { user: { id: 'userB' } });
    await useClubStore.getState().ensureClubsReady();
    expect(replication.sync).toHaveBeenCalledTimes(2);
  });

  it('a sign-in refresh of the same account does not force another sync', async () => {
    localStorage.setItem('myk9:clubs:syncPrincipal', 'userA');
    renderHook(() => useClubAccountReset());
    await useClubStore.getState().ensureClubsReady();

    auth.listener?.('SIGNED_IN', { user: { id: 'userA' } });
    await useClubStore.getState().ensureClubsReady();
    expect(replication.sync).toHaveBeenCalledTimes(1);
  });
});
