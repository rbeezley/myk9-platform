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
      isLoading: false,
      error: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('downloads once, then reuses the saved copy on reload', async () => {
    await preloadPeopleDirectory('account-a');
    await reload();
    await preloadPeopleDirectory('account-a');

    expect(harness.getAllUsers).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['p1']);
  });

  it("downloads again for another account and replaces the first account's copy", async () => {
    await preloadPeopleDirectory('account-a');
    harness.viewer.id = 'account-b';
    harness.getAllUsers.mockResolvedValue(whole('p2'));
    await reload();
    await preloadPeopleDirectory('account-b');

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(['p2']);
  });

  it('downloads again once the copy is old', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await preloadPeopleDirectory('account-a');
    vi.advanceTimersByTime(DIRECTORY_FRESH_MS + 1);
    await preloadPeopleDirectory('account-a');

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });

  it('downloads again after a short load', async () => {
    harness.getAllUsers.mockResolvedValue({
      ...whole('p1'),
      short: { tableName: 'people_directory', serverCount: 2, deviceCount: 1 },
    });
    await preloadPeopleDirectory('account-a');
    await preloadPeopleDirectory('account-a');

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });

  it('downloads again when the device clock moved back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await preloadPeopleDirectory('account-a');
    vi.setSystemTime(Date.now() - 60_000);
    await preloadPeopleDirectory('account-a');

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });

  it('does not stamp a read the account changed under', async () => {
    harness.getAllUsers.mockImplementation(async () => {
      harness.viewer.id = 'account-b';
      return whole('p1');
    });
    await preloadPeopleDirectory('account-a');

    expect(useUserStore.getState().directoryStamp).toBeNull();
  });

  it('downloads again after a sign-out removed the contact details', async () => {
    await preloadPeopleDirectory('account-a');
    bumpSignOutGeneration();
    await useUserStore.getState().redactContacts();
    expect(useUserStore.getState().directoryStamp).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.directoryStamp).toBeNull();
    await preloadPeopleDirectory('account-a');

    expect(harness.getAllUsers).toHaveBeenCalledTimes(2);
  });
});
