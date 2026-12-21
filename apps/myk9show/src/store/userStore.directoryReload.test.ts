/**
 * MYK9-3339: a reload reuses the people directory this account downloaded a few minutes ago, and
 * never one downloaded by another account.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  getAllUsers: vi.fn(),
  viewer: { id: 'account-a' as string | null },
}));

vi.mock('@/services/database/users', () => ({
  getAllUsers: harness.getAllUsers,
  updateUser: vi.fn(),
  createUser: vi.fn(),
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: harness.viewer.id ? { user: { id: harness.viewer.id } } : null },
        error: null,
      }),
    },
  },
}));

import { useUserStore } from '@/store/userStore';
import { DIRECTORY_FRESH_MS } from '@/store/userStoreDirectoryStamp';
import { bumpSignOutGeneration } from '@/store/userStoreContactRedaction';
import { preloadPeopleDirectory } from '@/services/database/users/peopleDirectoryPreload';

const SECRETARY = ['secretary', 'exhibitor'];
const STORAGE_KEY = 'myk9show-user-storage';
const row = (id: string) => ({ id, first_name: id, last_name: 'Jones', roles: [] });
const whole = (...ids: string[]) => ({ data: ids.map(row), error: null, short: null });
const ids = () => useUserStore.getState().users.map(user => user.id);

/** What a page reload does: the store starts empty and reads the saved copy back. */
async function reload() {
  const saved = localStorage.getItem(STORAGE_KEY);
  useUserStore.setState({ users: [], people: [], directoryStamp: null });
  if (saved) localStorage.setItem(STORAGE_KEY, saved);
  await useUserStore.persist.rehydrate();
}

describe('people directory at app start (MYK9-3339)', () => {
  beforeEach(() => {
    localStorage.clear();
    harness.viewer.id = 'account-a';
    harness.getAllUsers.mockReset();
    harness.getAllUsers.mockResolvedValue(whole('p1'));
    useUserStore.setState({
      users: [],
      people: [],
      directoryIncomplete: false,
      directoryStamp: null,
      directoryAccess: null,
      isLoading: false,
      error: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('downloads once, then reuses the saved copy on reload', async () => {
    await preloadPeopleDirectory('account-a', SECRETARY);
    await reload();
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['p1']);
  });

  it("downloads again for another account and replaces the first account's copy", async () => {
    await preloadPeopleDirectory('account-a', SECRETARY);
    harness.viewer.id = 'account-b';
    harness.getAllUsers.mockResolvedValue(whole('p2'));
    await reload();
    await preloadPeopleDirectory('account-b', SECRETARY);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(['p2']);
  });

  it('downloads again once the copy is old', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await preloadPeopleDirectory('account-a', SECRETARY);
    vi.advanceTimersByTime(DIRECTORY_FRESH_MS + 1);
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });

  it('downloads again after a short load', async () => {
    harness.getAllUsers.mockResolvedValue({
      ...whole('p1'),
      short: { tableName: 'people_directory', serverCount: 2, deviceCount: 1 },
    });
    await preloadPeopleDirectory('account-a', SECRETARY);
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });

  it('downloads again when the device clock moved back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await preloadPeopleDirectory('account-a', SECRETARY);
    vi.setSystemTime(Date.now() - 60_000);
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });

  it('drops the saved copy and downloads again when a role is taken away', async () => {
    await preloadPeopleDirectory('account-a', ['secretary', 'chairman']);
    // What a chairman alone may read is not asserted here: a failed read keeps nothing.
    harness.getAllUsers.mockResolvedValue({ data: [], error: new Error('refused'), short: null });
    await preloadPeopleDirectory('account-a', ['chairman']);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual([]);
  });

  it('downloads again, keeping the saved copy, when a role is added', async () => {
    await preloadPeopleDirectory('account-a', ['secretary']);
    harness.getAllUsers.mockResolvedValue({ data: [], error: new Error('offline'), short: null });
    await preloadPeopleDirectory('account-a', ['secretary', 'club_admin']);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(['p1']);
  });

  it('does not reuse the copy on an offline start, so the next start downloads', async () => {
    await preloadPeopleDirectory('account-a', SECRETARY);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    harness.getAllUsers.mockResolvedValue({ data: [], error: new Error('offline'), short: null });
    await preloadPeopleDirectory('account-a', SECRETARY);
    expect(ids()).toEqual(['p1']);

    onLine.mockReturnValue(true);
    harness.getAllUsers.mockResolvedValue(whole('p1', 'p2'));
    await reload();
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(ids()).toEqual(['p1', 'p2']);
  });

  it('does not stamp a read the account changed under', async () => {
    harness.getAllUsers.mockImplementation(async () => {
      harness.viewer.id = 'account-b';
      return whole('p1');
    });
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(useUserStore.getState().directoryStamp).toBeNull();
  });

  it('downloads again after a sign-out removed the contact details', async () => {
    await preloadPeopleDirectory('account-a', SECRETARY);
    bumpSignOutGeneration();
    await useUserStore.getState().redactContacts();
    expect(useUserStore.getState().directoryStamp).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.directoryStamp).toBeNull();
    await preloadPeopleDirectory('account-a', SECRETARY);

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });
});
