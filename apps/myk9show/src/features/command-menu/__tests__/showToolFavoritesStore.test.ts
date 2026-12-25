import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  loadPreferences: vi.fn(),
  updatePreferences: vi.fn(),
}));
vi.mock('@/services/preferences/userPreferencesService', () => ({
  userPreferencesService: service,
}));

import {
  favoritesNeedSync,
  readDeviceFavorites,
  resetFavoritesSyncForTests,
  useShowToolFavoritesStore,
} from '../showToolFavoritesStore';
import { EMPTY_FAVORITES } from '../showToolFavorites';

const serverWith = (showToolFavorites?: { ids: string[]; changedAt: number }) => ({
  data: showToolFavorites ? { showToolFavorites } : {},
});

beforeEach(() => {
  localStorage.clear();
  resetFavoritesSyncForTests();
  useShowToolFavoritesStore.setState({ userId: null, favorites: EMPTY_FAVORITES });
  service.loadPreferences.mockReset();
  service.updatePreferences.mockReset().mockResolvedValue({});
});

afterEach(() => {
  localStorage.clear();
  useShowToolFavoritesStore.setState({ userId: null, favorites: EMPTY_FAVORITES });
});

describe('My Tools favorites store (MYK9-3255)', () => {
  it("keeps each person's list apart on one device", () => {
    const store = useShowToolFavoritesStore.getState();
    store.load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-check-in-desk');
    useShowToolFavoritesStore.getState().load('bea');
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual([]);
    useShowToolFavoritesStore.getState().load('ann');
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual(['show-tool-check-in-desk']);
  });

  it('saves on the device at once, pending, and remembers the first star', () => {
    useShowToolFavoritesStore.getState().load('ann');
    expect(useShowToolFavoritesStore.getState().toggle('show-tool-access-codes')).toBe(true);
    const saved = readDeviceFavorites('ann');
    expect(saved.ids).toEqual(['show-tool-access-codes']);
    expect(saved.pending).toBe(true);
    expect(saved.starredOnce).toBe(true);
    expect(useShowToolFavoritesStore.getState().toggle('show-tool-access-codes')).toBe(false);
    expect(readDeviceFavorites('ann')).toMatchObject({ ids: [], starredOnce: true });
  });

  it('never saves anything but tool ids', () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    const raw = JSON.parse(localStorage.getItem('myk9-show-tool-favorites:ann') ?? '{}');
    expect(Object.keys(raw).sort()).toEqual([
      'changedAt',
      'ids',
      'pending',
      'starredOnce',
      'unmerged',
    ]);
  });

  it('pushes an unsent change to the account and clears pending', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockResolvedValue(serverWith());
    await useShowToolFavoritesStore.getState().sync();
    expect(service.updatePreferences).toHaveBeenCalledWith('ann', {
      data: {
        showToolFavorites: {
          ids: ['show-tool-access-codes'],
          changedAt: readDeviceFavorites('ann').changedAt,
        },
      },
    });
    expect(readDeviceFavorites('ann').pending).toBe(false);
    expect(favoritesNeedSync(useShowToolFavoritesStore.getState())).toBe(false);
  });

  it("adopts another device's newer list", async () => {
    useShowToolFavoritesStore.getState().load('ann');
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: Date.now() + 1000 })
    );
    await useShowToolFavoritesStore.getState().sync();
    expect(service.updatePreferences).not.toHaveBeenCalled();
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual(['show-tool-volunteers']);
  });

  it('keeps the change pending when the account cannot be reached', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockRejectedValue(new Error('offline'));
    await useShowToolFavoritesStore.getState().sync();
    expect(readDeviceFavorites('ann')).toMatchObject({
      ids: ['show-tool-access-codes'],
      pending: true,
    });
    expect(favoritesNeedSync(useShowToolFavoritesStore.getState())).toBe(true);
  });

  it('keeps a star another tab saved when this tab stars next', () => {
    useShowToolFavoritesStore.getState().load('ann');
    // Another tab of the same person saves a newer list on this device.
    localStorage.setItem(
      'myk9-show-tool-favorites:ann',
      JSON.stringify({
        ids: ['show-tool-check-in-desk'],
        changedAt: Date.now() + 1000,
        pending: true,
        starredOnce: true,
      })
    );
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    expect(readDeviceFavorites('ann').ids).toEqual([
      'show-tool-check-in-desk',
      'show-tool-access-codes',
    ]);
  });

  it("picks up another tab's newer list when the menu opens again", () => {
    useShowToolFavoritesStore.getState().load('ann');
    localStorage.setItem(
      'myk9-show-tool-favorites:ann',
      JSON.stringify({ ids: ['show-tool-volunteers'], changedAt: 5, pending: false })
    );
    useShowToolFavoritesStore.getState().load('ann');
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual(['show-tool-volunteers']);
  });

  it('keeps and sends a star when this device cannot save', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    const setItem = vi.mocked(localStorage.setItem);
    setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    expect(readDeviceFavorites('ann').ids).toEqual([]);
    service.loadPreferences.mockResolvedValue(serverWith());
    await useShowToolFavoritesStore.getState().sync();
    expect(service.updatePreferences).toHaveBeenCalledWith('ann', {
      data: { showToolFavorites: expect.objectContaining({ ids: ['show-tool-access-codes'] }) },
    });
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual(['show-tool-access-codes']);
  });

  it('keeps a star made while a sync is under way, still pending', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    let release: (value: unknown) => void = () => {};
    service.loadPreferences.mockResolvedValue(serverWith());
    service.updatePreferences.mockReturnValue(new Promise(resolve => (release = resolve)));
    const running = useShowToolFavoritesStore.getState().sync();
    // Starred again while the first list is still on its way to the account.
    await vi.waitFor(() => expect(service.updatePreferences).toHaveBeenCalled());
    useShowToolFavoritesStore.getState().toggle('show-tool-volunteers');
    release({});
    await running;
    expect(readDeviceFavorites('ann')).toMatchObject({
      ids: ['show-tool-access-codes', 'show-tool-volunteers'],
      pending: true,
    });
    expect(favoritesNeedSync(useShowToolFavoritesStore.getState())).toBe(true);
  });

  it('adds a first star on a new device to the account list, not over it (MYK9-3574)', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    // Starred before the account's list arrived.
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 })
    );
    await useShowToolFavoritesStore.getState().sync();
    const merged = ['show-tool-volunteers', 'show-tool-access-codes'];
    expect(service.updatePreferences).toHaveBeenCalledWith('ann', {
      data: { showToolFavorites: { ids: merged, changedAt: expect.any(Number) } },
    });
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual(merged);
    expect(readDeviceFavorites('ann')).toMatchObject({ ids: merged, pending: false });
    expect(readDeviceFavorites('ann').unmerged).toBeUndefined();
  });

  it('still adds to the account list after the first try to reach it failed', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockRejectedValueOnce(new Error('offline'));
    await useShowToolFavoritesStore.getState().sync();
    useShowToolFavoritesStore.setState({ userId: null, favorites: EMPTY_FAVORITES });
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-check-in-desk');
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 })
    );
    await useShowToolFavoritesStore.getState().sync();
    expect(readDeviceFavorites('ann').ids).toEqual([
      'show-tool-volunteers',
      'show-tool-access-codes',
      'show-tool-check-in-desk',
    ]);
  });

  it("keeps the account's list when a star made while merging is undone or added", async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    let release: (value: unknown) => void = () => {};
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 })
    );
    service.updatePreferences.mockReturnValue(new Promise(resolve => (release = resolve)));
    const running = useShowToolFavoritesStore.getState().sync();
    await vi.waitFor(() => expect(service.updatePreferences).toHaveBeenCalled());
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    useShowToolFavoritesStore.getState().toggle('show-tool-check-in-desk');
    release({});
    await running;
    expect(readDeviceFavorites('ann')).toMatchObject({
      ids: ['show-tool-volunteers', 'show-tool-check-in-desk'],
      pending: true,
    });
    expect(readDeviceFavorites('ann').unmerged).toBeUndefined();
  });

  it('lets a tool be unstarred once a new device has sent its first list', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockResolvedValue(serverWith());
    await useShowToolFavoritesStore.getState().sync();
    const sent = readDeviceFavorites('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockResolvedValue(serverWith(sent));
    await useShowToolFavoritesStore.getState().sync();
    expect(readDeviceFavorites('ann').ids).toEqual([]);
  });

  it('keeps an unstar when the merge reached the account but its answer was lost', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    let account = { ids: ['show-tool-volunteers'], changedAt: 5 };
    service.loadPreferences.mockImplementation(async () => serverWith(account));
    service.updatePreferences.mockImplementationOnce(async (_user, update) => {
      account = update.data.showToolFavorites;
      throw new Error('connection lost');
    });
    await useShowToolFavoritesStore.getState().sync();
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    await useShowToolFavoritesStore.getState().sync();
    expect(readDeviceFavorites('ann').ids).toEqual(['show-tool-volunteers']);
    expect(service.updatePreferences).toHaveBeenLastCalledWith('ann', {
      data: { showToolFavorites: expect.objectContaining({ ids: ['show-tool-volunteers'] }) },
    });
  });

  it('shows the merged list to a tab still holding the new stars', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    const otherTab = useShowToolFavoritesStore.getState().favorites;
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 })
    );
    await useShowToolFavoritesStore.getState().sync();
    useShowToolFavoritesStore.setState({ userId: 'ann', favorites: otherTab });
    useShowToolFavoritesStore.getState().load('ann');
    expect(useShowToolFavoritesStore.getState().favorites.ids).toEqual([
      'show-tool-volunteers',
      'show-tool-access-codes',
    ]);
  });

  it('adds a star made while the account list was still on its way', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    let arrive: (value: unknown) => void = () => {};
    service.loadPreferences.mockReturnValue(new Promise(resolve => (arrive = resolve)));
    const running = useShowToolFavoritesStore.getState().sync();
    await vi.waitFor(() => expect(service.loadPreferences).toHaveBeenCalled());
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    arrive(serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 }));
    await running;
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 })
    );
    await useShowToolFavoritesStore.getState().sync();
    expect(readDeviceFavorites('ann').ids).toEqual([
      'show-tool-volunteers',
      'show-tool-access-codes',
    ]);
  });

  it('still adds to a list another device saved after a first send here failed', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    service.loadPreferences.mockResolvedValueOnce(serverWith());
    service.updatePreferences.mockRejectedValueOnce(new Error('offline'));
    await useShowToolFavoritesStore.getState().sync();
    useShowToolFavoritesStore.getState().toggle('show-tool-check-in-desk');
    service.loadPreferences.mockResolvedValue(
      serverWith({ ids: ['show-tool-volunteers'], changedAt: 5 })
    );
    await useShowToolFavoritesStore.getState().sync();
    expect(readDeviceFavorites('ann').ids).toEqual([
      'show-tool-volunteers',
      'show-tool-access-codes',
      'show-tool-check-in-desk',
    ]);
  });

  it('holds an unstar made while the very first list was being sent', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    let release: (value: unknown) => void = () => {};
    service.loadPreferences.mockResolvedValue(serverWith());
    service.updatePreferences.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
    const running = useShowToolFavoritesStore.getState().sync();
    await vi.waitFor(() => expect(service.updatePreferences).toHaveBeenCalled());
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    release({});
    await running;
    expect(readDeviceFavorites('ann')).toMatchObject({ ids: [], pending: true });
    expect(readDeviceFavorites('ann').unmerged).toBeUndefined();
  });

  it('drops the additions mark in a tab still holding it once another tab has sent', async () => {
    useShowToolFavoritesStore.getState().load('ann');
    useShowToolFavoritesStore.getState().toggle('show-tool-access-codes');
    const otherTab = useShowToolFavoritesStore.getState().favorites;
    service.loadPreferences.mockResolvedValue(serverWith());
    await useShowToolFavoritesStore.getState().sync();
    useShowToolFavoritesStore.setState({ userId: 'ann', favorites: otherTab });
    useShowToolFavoritesStore.getState().load('ann');
    expect(useShowToolFavoritesStore.getState().favorites.unmerged).toBeUndefined();
  });
});
