/**
 * Where My Tools lives (MYK9-3255). Device first: each person's list is saved on this device under
 * their own user id, so it works offline and two secretaries sharing a laptop each see their own.
 * Their account preferences are the sync target, so the list follows them to other devices; the
 * newer list wins as a whole (`reconcileFavorites`).
 *
 * The server is asked only when the launcher opens (once a session, or again while a change is
 * still unsent) and after a star, never at start-up.
 */

import { create } from 'zustand';
import { createSyncedIdListStorage } from '@/services/preferences/syncedIdListStorage';
import { reportStoreError } from '@/utils/standardizedErrorHandler';
import { EMPTY_FAVORITES, toggleId, type DeviceFavorites } from './showToolFavorites';

const storage = createSyncedIdListStorage('myk9-show-tool-favorites', 'showToolFavorites');

export const readDeviceFavorites = storage.read;

interface ShowToolFavoritesState {
  /** Whose list is loaded; null when no one is signed in. */
  userId: string | null;
  favorites: DeviceFavorites;
  /**
   * Loads the signed-in person's list from this device; another person's list is dropped. Called
   * again for the same person, it picks up a newer list another tab saved.
   */
  load: (userId: string | null) => void;
  /** Stars or unstars a tool; returns true when it was added. */
  toggle: (id: string) => boolean;
  /** Settles this device's list with the account's; a failure leaves the change pending. */
  sync: () => Promise<void>;
}

export const useShowToolFavoritesStore = create<ShowToolFavoritesState>()((set, get) => ({
  userId: null,
  favorites: EMPTY_FAVORITES,

  load: userId => {
    const current = get();
    if (current.userId === userId) {
      if (!userId) return;
      const latest = storage.freshest(userId, current.favorites);
      if (latest !== current.favorites) set({ favorites: latest });
      return;
    }
    set({ userId, favorites: userId ? storage.read(userId) : EMPTY_FAVORITES });
  },

  toggle: id => {
    const { userId } = get();
    if (!userId) return false;
    // Start from the newest list, so a star made in another tab is kept, not overwritten.
    const favorites = storage.freshest(userId, get().favorites);
    const added = !favorites.ids.includes(id);
    set({ favorites: storage.change(userId, favorites, toggleId(favorites.ids, id)) });
    return added;
  },

  sync: () => {
    const { userId } = get();
    if (!userId) return Promise.resolve();
    return storage
      .sync(userId, {
        inMemory: () => (get().userId === userId ? get().favorites : null),
        apply: favorites => {
          if (get().userId === userId) set({ favorites });
        },
      })
      .catch(err => reportStoreError('syncShowToolFavorites', 'showToolFavorites', err));
  },
}));

/**
 * Keeps the loaded list in step with the person's other tabs: the browser tells every other tab when
 * one saves, so the next open of the menu here already shows (and edits) the newest list. Returns the
 * function that stops listening.
 */
export function followOtherTabs(): () => void {
  const onStorage = (event: StorageEvent) => {
    const { userId } = useShowToolFavoritesStore.getState();
    if (userId && event.key === storage.keyFor(userId))
      useShowToolFavoritesStore.getState().load(userId);
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/** Whether the launcher should ask the server on opening: once a session, or with a change unsent. */
export function favoritesNeedSync(state: Pick<ShowToolFavoritesState, 'userId' | 'favorites'>) {
  return state.userId !== null && storage.needsSync(state.userId, state.favorites);
}

/** Test seam: forget which users were read this session. */
export const resetFavoritesSyncForTests = storage.reset;
