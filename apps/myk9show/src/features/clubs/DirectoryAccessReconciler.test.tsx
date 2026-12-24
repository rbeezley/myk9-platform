import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';

/**
 * MYK9-3418: an exhibitor's dog replica holds only the dogs they could read, and
 * incremental sync never fetches older ones, so gaining staff access must force a
 * full sync, with the app open or not.
 */
const rpc = vi.fn();
let roles: UserRole[] | null = null;
let accountId = 'user-1';
const reload = vi.fn();
const dogSync = vi.fn();
const registrationSync = vi.fn();
const loadUsers = vi.fn();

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
  useAuthContext: () => ({ userWithRoles: roles ? { id: accountId, roles } : null }),
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: {
    sync: (...args: unknown[]) => dogSync(...args),
    // The exhibitor's own replica was first filled during this app session.
    getSyncMetadataOrThrow: vi.fn(async () => ({ lastFullSyncAt: Date.now() + 1000 })),
  },
}));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: {
    sync: (...args: unknown[]) => registrationSync(...args),
  },
}));
vi.mock('@/store/userStore', () => ({
  useUserStore: {
    getState: () => ({ loadUsers, error: null, directoryIncomplete: false }),
  },
}));

const { DirectoryAccessReconciler } = await import('./DirectoryAccessReconciler');
const { readLastDirectoryAccess, writeLastDirectoryAccess } =
  await import('./directoryAccessReconcile');

describe('DirectoryAccessReconciler', () => {
  beforeEach(() => {
    window.localStorage.clear();
    roles = null;
    accountId = 'user-1';
    reload.mockReset();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    });
    rpc.mockReset().mockResolvedValue({ data: true, error: null });
    dogSync.mockReset().mockResolvedValue({ success: true });
    registrationSync.mockReset().mockResolvedValue({ success: true });
    loadUsers.mockReset().mockResolvedValue(undefined);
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

  // MYK9-3414: losing the directory reloads the app. A fresh start already drops what
  // the account can no longer read (replica id scans, the people directory).
  describe('when access ends while the app is open', () => {
    const FIVE_MINUTES = 5 * 60_000 + 1000;

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function openAsSecretary() {
      roles = [UserRole.SECRETARY];
      const view = render(<DirectoryAccessReconciler />);
      await waitFor(() => expect(readLastDirectoryAccess('user-1')).toBe(true));
      return view;
    }

    it('reloads when the club approval is revoked', async () => {
      await openAsSecretary();
      rpc.mockResolvedValue({ data: false, error: null });

      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    });

    it('reloads when the staff role is removed, once the server agrees', async () => {
      const view = await openAsSecretary();
      rpc.mockResolvedValue({ data: false, error: null });

      roles = [UserRole.EXHIBITOR];
      view.rerender(<DirectoryAccessReconciler />);

      await waitFor(() => expect(reload).toHaveBeenCalled());
    });

    it('does not reload when the roles fell back but the server still allows it', async () => {
      const view = await openAsSecretary();
      rpc.mockClear();

      roles = [UserRole.EXHIBITOR];
      view.rerender(<DirectoryAccessReconciler />);

      await waitFor(() => expect(rpc).toHaveBeenCalledWith('can_read_dog_directory'));
      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);
      expect(reload).not.toHaveBeenCalled();
    });

    it('asks again when the server could not be reached', async () => {
      const view = await openAsSecretary();
      rpc.mockResolvedValue({ data: null, error: new Error('offline') });
      roles = [UserRole.EXHIBITOR];
      view.rerender(<DirectoryAccessReconciler />);
      await vi.advanceTimersByTimeAsync(1000);
      expect(reload).not.toHaveBeenCalled();

      rpc.mockResolvedValue({ data: false, error: null });
      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

      await waitFor(() => expect(reload).toHaveBeenCalled());
    });

    // Started offline, or revoked while the app was shut: a failed first load can have
    // kept the saved copy, so the record from the earlier visit counts as open.
    it('reloads when an earlier visit had it open and it is now closed', async () => {
      writeLastDirectoryAccess('user-1', true);
      rpc.mockResolvedValue({ data: false, error: null });
      roles = [UserRole.SECRETARY];

      render(<DirectoryAccessReconciler />);

      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
      expect(readLastDirectoryAccess('user-1')).toBe(false);
    });

    it('does not reload a device that never had it open', async () => {
      writeLastDirectoryAccess('user-1', false);
      rpc.mockResolvedValue({ data: false, error: null });
      roles = [UserRole.SECRETARY];

      render(<DirectoryAccessReconciler />);
      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

      expect(reload).not.toHaveBeenCalled();
    });

    it('asks to reload again when the reload was cancelled', async () => {
      await openAsSecretary();
      rpc.mockResolvedValue({ data: false, error: null });
      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

      // Still here: the browser's "leave this page?" prompt was cancelled.
      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

      await waitFor(() => expect(reload.mock.calls.length).toBeGreaterThan(1));
    });

    it('does not reload when another account signs in', async () => {
      const view = await openAsSecretary();
      rpc.mockResolvedValue({ data: false, error: null });

      accountId = 'user-2';
      roles = [UserRole.EXHIBITOR];
      view.rerender(<DirectoryAccessReconciler />);
      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

      expect(reload).not.toHaveBeenCalled();
    });
  });
});
