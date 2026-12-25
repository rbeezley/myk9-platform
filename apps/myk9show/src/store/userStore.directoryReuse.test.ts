/**
 * MYK9-3550: a reload reuses the saved directory only when the server confirms
 * this account may read it and the content is what was downloaded.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/types/user-types';

const server = vi.hoisted(() => ({ getAllUsers: vi.fn(), rpc: vi.fn() }));
vi.mock('@/services/database/users', () => ({
  getAllUsers: server.getAllUsers,
  updateUser: vi.fn(),
  createUser: vi.fn(),
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc: server.rpc } }));

import { useUserStore } from '@/store/userStore';

const STORAGE_KEY = 'myk9show-user-storage';
const row = { id: 'p1', first_name: 'Ann', last_name: 'Jones', phone: '555-0100', roles: [] };
const answer = (data: string | null, error: unknown = null) =>
  server.rpc.mockResolvedValue({ data, error });
const load = (accountId = 'account-1') =>
  useUserStore.getState().loadUsers({ includeRoleLabels: false, reuseSavedCopyFor: accountId });
const phones = () => useUserStore.getState().users.map(user => user.phone);

describe('userStore directory reuse (MYK9-3550)', () => {
  beforeEach(async () => {
    localStorage.clear();
    server.getAllUsers.mockReset();
    server.rpc.mockReset();
    server.getAllUsers.mockResolvedValue({ data: [row], error: null, short: null });
    useUserStore.getState().setUsers([] as User[]);
    useUserStore.setState({ directoryIncomplete: false, serverSaid: null });
    answer('stamp-1');
    await load();
    server.getAllUsers.mockClear();
  });

  it('does not download a current saved copy again', async () => {
    await load();

    expect(server.rpc).toHaveBeenCalledWith('people_directory_stamp');
    expect(server.getAllUsers).not.toHaveBeenCalled();
    expect(phones()).toEqual(['555-0100']);
    expect(useUserStore.getState().isLoading).toBe(false);
  });

  it('keeps the stamp with the saved copy, so a reload of the page reuses it', async () => {
    const saved = localStorage.getItem(STORAGE_KEY) as string;
    useUserStore.getState().setUsers([]);
    useUserStore.setState({ serverSaid: null }); // as a fresh page is
    localStorage.setItem(STORAGE_KEY, saved);
    await useUserStore.persist.rehydrate();

    await load();

    expect(server.getAllUsers).not.toHaveBeenCalled();
    expect(phones()).toEqual(['555-0100']);
  });

  it('downloads when the directory changed on the server', async () => {
    answer('stamp-2');

    await load();

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
  });

  it('does not use the saved copy for an account that lost access', async () => {
    answer(null);
    server.getAllUsers.mockResolvedValue({ data: [], error: null, short: null });

    await load();

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
    expect(useUserStore.getState().users).toEqual([]);
  });

  // The download after a denial can fail or come back short; the copy is gone either way.
  it.each([
    ['fails', { data: [], error: new Error('offline'), short: null }],
    [
      'comes back short',
      {
        data: [],
        error: null,
        short: { tableName: 'people_directory', serverCount: 1, deviceCount: 0 },
      },
    ],
  ])(
    'drops the saved copy of an account that lost access when the download %s',
    async (_n, result) => {
      answer(null);
      server.getAllUsers.mockResolvedValue(result);

      await load();

      expect(useUserStore.getState().users).toEqual([]);
      expect(useUserStore.getState().people).toEqual([]);
      expect(localStorage.getItem(STORAGE_KEY)).not.toContain('555-0100');
    }
  );

  describe('slow or blocked storage', () => {
    const emptyShort = {
      data: [],
      error: null,
      short: { tableName: 'people_directory', serverCount: 1, deviceCount: 0 },
    };
    let getItem: ReturnType<typeof vi.spyOn>;
    let releaseHung: (() => void)[] = [];

    /** The next reads of the saved copy take `delays` ms each; no delay means never. */
    const slowStorage = (...delays: (number | undefined)[]) => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
      vi.useFakeTimers();
      getItem = vi.spyOn(useUserStore.persist.getOptions().storage!, 'getItem');
      for (const delay of delays) {
        getItem.mockImplementationOnce(
          () =>
            new Promise(resolve => {
              if (delay === undefined) releaseHung.push(() => resolve(saved));
              else setTimeout(() => resolve(saved), delay);
            })
        );
      }
      // The app-start read, still running when the load begins.
      useUserStore.setState({ users: [], people: [], directoryStamp: null });
      void useUserStore.persist.rehydrate();
    };
    const settle = async (...loads: Promise<void>[]) => {
      await vi.advanceTimersByTimeAsync(30_000);
      await Promise.all(loads);
    };

    afterEach(async () => {
      // A read left hanging would stay shared with the next test's loads.
      releaseHung.forEach(release => release());
      releaseHung = [];
      await vi.advanceTimersByTimeAsync(0);
      getItem.mockRestore();
      vi.useRealTimers();
    });

    it('still asks the server and downloads when the saved copy never reads', async () => {
      slowStorage(undefined, undefined);

      await settle(load());

      expect(server.getAllUsers).toHaveBeenCalledTimes(1);
      expect(phones()).toEqual(['555-0100']);
    });

    it('never lets a late saved copy replace what the server sent', async () => {
      slowStorage(10_000, 10_000);
      server.getAllUsers.mockResolvedValue({
        data: [{ ...row, phone: '555-0199' }],
        error: null,
        short: null,
      });

      await settle(load());

      expect(phones()).toEqual(['555-0199']);
    });

    it('keeps a denied copy gone when it is read late', async () => {
      answer(null);
      server.getAllUsers.mockResolvedValue(emptyShort);
      slowStorage(10_000, 10_000);

      await settle(load());

      expect(useUserStore.getState().users).toEqual([]);
    });

    it('keeps saved people a short download missed, read late', async () => {
      server.getAllUsers.mockResolvedValue({
        data: [{ ...row, id: 'p2', first_name: 'Bea' }],
        error: null,
        short: { tableName: 'people_directory', serverCount: 2, deviceCount: 1 },
      });
      answer('stamp-2');
      slowStorage(10_000, 10_000);

      await settle(load());

      const ids = useUserStore.getState().users.map(user => user.id);
      expect(ids.sort()).toEqual(['p1', 'p2']);
      expect(useUserStore.getState().people).toEqual(useUserStore.getState().users);
      expect(useUserStore.getState().directoryIncomplete).toBe(true);
      // Saved too, so a reload keeps them without another write.
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').state;
      expect(saved.users.map((user: User) => user.id).sort()).toEqual(['p1', 'p2']);
      expect(saved.directoryIncomplete).toBe(true);
    });

    // Sign-out must not wait for storage that may never answer.
    it('removes contacts from memory while the saved copy never reads', async () => {
      slowStorage(undefined, undefined);
      await settle(load());
      expect(phones()).toEqual(['555-0100']);

      void useUserStore.getState().redactContacts();

      expect(phones()).toEqual([undefined]);
      expect(useUserStore.getState().users).toHaveLength(1);
    });

    it('shares one read between overlapping loads', async () => {
      answer(null);
      server.getAllUsers.mockResolvedValue(emptyShort);
      slowStorage(500, 1000, 2000);

      await settle(load(), load());

      // The app-start read, then one more shared by both loads.
      expect(getItem).toHaveBeenCalledTimes(2);
      expect(useUserStore.getState().users).toEqual([]);
    });
  });

  it('does not use the saved copy after sign-out', async () => {
    await useUserStore.getState().redactContacts();

    await load();

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
  });

  it('writes the directory once for memory and once to confirm at sign-out', async () => {
    const setItem = vi.spyOn(useUserStore.persist.getOptions().storage!, 'setItem');

    await useUserStore.getState().redactContacts();

    expect(setItem).toHaveBeenCalledTimes(2);
    setItem.mockRestore();
  });

  it('does not use the saved copy for another account', async () => {
    await load('account-2');

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
  });

  it('downloads when this device changed the saved copy itself', async () => {
    useUserStore.getState().removeUser('p1');

    await load();

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
  });

  it('downloads again after a short load', async () => {
    answer('stamp-2');
    server.getAllUsers.mockResolvedValueOnce({
      data: [row],
      error: null,
      short: { tableName: 'people_directory', serverCount: 2, deviceCount: 1 },
    });
    await load();
    server.getAllUsers.mockClear();

    await load();

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
  });

  // Offline, or a database without the function: today's behaviour.
  it.each([
    ['the server answers with an error', () => answer(null, { message: 'missing' })],
    ['the device is offline', () => server.rpc.mockRejectedValue(new Error('Failed to fetch'))],
  ])('takes the download path when %s', async (_name, arrange) => {
    arrange();
    server.getAllUsers.mockResolvedValue({ data: [], error: new Error('offline'), short: null });

    await load();

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
    expect(phones()).toEqual(['555-0100']);
    expect(useUserStore.getState().directoryIncomplete).toBe(true);
  });

  it('downloads for a caller that does not ask to reuse', async () => {
    await useUserStore.getState().loadUsers({ includeRoleLabels: false });

    expect(server.getAllUsers).toHaveBeenCalledTimes(1);
  });
});
