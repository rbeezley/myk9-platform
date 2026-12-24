import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, render, waitFor } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';

/**
 * MYK9-3418: an exhibitor's dog replica holds only the dogs they could read, and
 * incremental sync never fetches older ones, so gaining staff access must force a
 * full sync, with the app open or not.
 */
const rpc = vi.fn();
let roles: UserRole[] | null = null;
const dogSync = vi.fn();
const registrationSync = vi.fn();
const loadUsers = vi.fn();
const setUsers = vi.fn();
const dogPrune = vi.fn();
const registrationPrune = vi.fn();
const placeholderPrune = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: roles ? { id: 'user-1', roles } : null }),
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: {
    sync: (...args: unknown[]) => dogSync(...args),
    reconcileDeleted: () => dogPrune(),
    // The exhibitor's own replica was first filled during this app session.
    getSyncMetadataOrThrow: vi.fn(async () => ({ lastFullSyncAt: Date.now() + 1000 })),
  },
}));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: {
    sync: (...args: unknown[]) => registrationSync(...args),
    reconcileWithServerIds: () => registrationPrune(),
    removeResolvedPlaceholders: () => placeholderPrune(),
  },
}));
vi.mock('@/store/userStore', () => ({
  useUserStore: {
    getState: () => ({ loadUsers, setUsers, error: null, directoryIncomplete: false }),
    persist: { rehydrate: vi.fn().mockResolvedValue(undefined) },
  },
}));

const { DirectoryAccessReconciler } = await import('./DirectoryAccessReconciler');
const { readLastDirectoryAccess, writeLastDirectoryAccess } =
  await import('./directoryAccessReconcile');

describe('DirectoryAccessReconciler', () => {
  beforeEach(() => {
    window.localStorage.clear();
    roles = null;
    rpc.mockReset().mockResolvedValue({ data: true, error: null });
    dogSync.mockReset().mockResolvedValue({ success: true });
    registrationSync.mockReset().mockResolvedValue({ success: true });
    loadUsers.mockReset().mockResolvedValue(undefined);
    setUsers.mockReset();
    dogPrune.mockReset().mockResolvedValue(0);
    registrationPrune.mockReset().mockResolvedValue({ removed: 0, fetched: 0 });
    placeholderPrune.mockReset().mockResolvedValue(0);
  });

  async function expectFullRefresh(): Promise<void> {
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(true));
    expect(dogSync).toHaveBeenCalledWith('', { forceFullSync: true });
    expect(registrationSync).toHaveBeenCalledWith(undefined, { forceFullSync: true });
    expect(loadUsers).toHaveBeenCalled();
  }

  it('refreshes everything when an exhibitor becomes a secretary while the app is open', async () => {
    roles = [UserRole.EXHIBITOR];
    const view = render(<DirectoryAccessReconciler />);
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(false));
    expect(dogSync).not.toHaveBeenCalled();

    roles = [UserRole.EXHIBITOR, UserRole.SECRETARY];
    view.rerender(<DirectoryAccessReconciler />);

    await expectFullRefresh();
  });

  it('refreshes when the promotion happened while the app was closed', async () => {
    roles = [UserRole.EXHIBITOR];
    const first = render(<DirectoryAccessReconciler />);
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(false));
    first.unmount();

    roles = [UserRole.SECRETARY];
    render(<DirectoryAccessReconciler />);

    await expectFullRefresh();
  });

  it('refreshes when an exhibitor becomes a site admin, without asking the server', async () => {
    roles = [UserRole.EXHIBITOR];
    const view = render(<DirectoryAccessReconciler />);
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(false));

    roles = [UserRole.SITE_ADMIN];
    view.rerender(<DirectoryAccessReconciler />);

    await expectFullRefresh();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('removes saved directory rows and caches when the staff role is removed (MYK9-3414)', async () => {
    writeLastDirectoryAccess('user-1', true);
    rpc.mockResolvedValue({ data: false, error: null });
    roles = [UserRole.EXHIBITOR];
    const client = createTestQueryClient();
    const keys = [
      ['person-picker', 'search', 'a'],
      ['registration-dogs', 'x'],
      ['person', 'p1'],
      ['registrations', 'dog', 'd1'],
      ['some-other-cached-screen'],
    ];
    keys.forEach(key => client.setQueryData(key, 'saved'));

    render(<DirectoryAccessReconciler />, { queryClient: client });

    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(false));
    expect(dogPrune).toHaveBeenCalled();
    expect(registrationPrune).toHaveBeenCalled();
    expect(setUsers).toHaveBeenCalledWith([]);
    expect(loadUsers).not.toHaveBeenCalled();
    await waitFor(() => keys.forEach(key => expect(client.getQueryData(key)).toBeUndefined()));
  });

  it('reloads people, and retries later, when approval is revoked and a prune fails', async () => {
    writeLastDirectoryAccess('user-1', true);
    rpc.mockResolvedValue({ data: false, error: null });
    dogPrune.mockResolvedValue(null);
    roles = [UserRole.SECRETARY];

    render(<DirectoryAccessReconciler />);

    await waitFor(() => expect(loadUsers).toHaveBeenCalled());
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe('unsettled'));
    // The old copy goes first: a failed or short reload must not keep it.
    expect(setUsers).toHaveBeenCalledWith([]);
    expect(setUsers.mock.invocationCallOrder[0]).toBeLessThan(
      loadUsers.mock.invocationCallOrder[0]!
    );
  });

  it('retries a failed removal when the device comes back online', async () => {
    writeLastDirectoryAccess('user-1', true);
    rpc.mockResolvedValue({ data: false, error: null });
    dogPrune.mockResolvedValueOnce(null);
    roles = [UserRole.EXHIBITOR];

    render(<DirectoryAccessReconciler />);
    await waitFor(() => expect(registrationPrune).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe('unsettled'));
    window.dispatchEvent(new Event('online'));

    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(false));
    expect(dogPrune).toHaveBeenCalledTimes(2);
  });

  it('records a half-finished opening, so a later revocation still removes it', async () => {
    writeLastDirectoryAccess('user-1', false);
    registrationSync.mockResolvedValue({ success: false });
    roles = [UserRole.SECRETARY];

    render(<DirectoryAccessReconciler />);

    await waitFor(() => expect(registrationSync).toHaveBeenCalled());
    expect(readLastDirectoryAccess('user-1')).toBe('unsettled');
  });

  it('notices a revoked approval while the app stays open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      roles = [UserRole.SECRETARY];
      render(<DirectoryAccessReconciler />);
      await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(true));

      rpc.mockResolvedValue({ data: false, error: null });
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 1000);

      await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(false));
      expect(dogPrune).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes nothing when the roles fell back but the server still allows it', async () => {
    writeLastDirectoryAccess('user-1', true);
    roles = [UserRole.EXHIBITOR];

    render(<DirectoryAccessReconciler />);

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('can_read_dog_directory'));
    expect(readLastDirectoryAccess('user-1')).toBe(true);
    expect(dogPrune).not.toHaveBeenCalled();
    expect(setUsers).not.toHaveBeenCalled();
  });

  it('records nothing while the roles are unknown', () => {
    render(<DirectoryAccessReconciler />);
    expect(readLastDirectoryAccess('user-1')).toBeNull();
  });

  it('does not pull twice for a secretary whose replica was filled this session', async () => {
    roles = [UserRole.SECRETARY];
    render(<DirectoryAccessReconciler />);
    await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(true));
    expect(dogSync).not.toHaveBeenCalled();
  });
});
