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
import { userPreferencesService } from '@/services/preferences/userPreferencesService';
import { enqueuePreferenceWrite } from '@/services/preferences/themeSync';
import { reportStoreError } from '@/utils/standardizedErrorHandler';
import {
  cleanIds,
  EMPTY_FAVORITES,
  parseRecord,
  reconcileFavorites,
  toggleId,
  type DeviceFavorites,
} from './showToolFavorites';

const keyFor = (userId: string) => `myk9-show-tool-favorites:${userId}`;

export function readDeviceFavorites(userId: string): DeviceFavorites {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return EMPTY_FAVORITES;
    const parsed = JSON.parse(raw) as Partial<DeviceFavorites>;
    const changedAt = typeof parsed.changedAt === 'number' ? parsed.changedAt : 0;
    return {
      ids: cleanIds(parsed.ids),
      changedAt: Number.isFinite(changedAt) ? changedAt : 0,
      pending: parsed.pending === true,
      starredOnce: parsed.starredOnce === true,
      ...(parsed.unmerged === true && { unmerged: true as const }),
    };
  } catch {
    return EMPTY_FAVORITES;
  }
}

function writeDeviceFavorites(userId: string, favorites: DeviceFavorites): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(favorites));
  } catch {
    // Storage full or blocked: the in-memory list still applies this session.
  }
}

/**
 * The newer of this device's saved copy and the list in memory. Another tab may have saved a newer
 * list; storage that is full or blocked leaves only the copy in memory.
 */
function freshest(userId: string, inMemory: DeviceFavorites | null): DeviceFavorites {
  const saved = readDeviceFavorites(userId);
  if (!inMemory || inMemory.changedAt < saved.changedAt) return saved;
  // Same list, but another tab has since sent it: its copy no longer marks the stars as additions.
  const sentElsewhere =
    inMemory.changedAt === saved.changedAt && inMemory.unmerged && !saved.unmerged;
  return sentElsewhere ? saved : inMemory;
}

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

/** Users whose list has been read from the server this session. */
const syncedUsers = new Set<string>();

export const useShowToolFavoritesStore = create<ShowToolFavoritesState>()((set, get) => ({
  userId: null,
  favorites: EMPTY_FAVORITES,

  load: userId => {
    const current = get();
    if (current.userId === userId) {
      if (!userId) return;
      const latest = freshest(userId, current.favorites);
      if (latest !== current.favorites) set({ favorites: latest });
      return;
    }
    set({ userId, favorites: userId ? readDeviceFavorites(userId) : EMPTY_FAVORITES });
  },

  toggle: id => {
    const { userId } = get();
    if (!userId) return false;
    // Start from the newest list, so a star made in another tab is kept, not overwritten.
    const favorites = freshest(userId, get().favorites);
    const added = !favorites.ids.includes(id);
    const next: DeviceFavorites = {
      ids: toggleId(favorites.ids, id),
      // Strictly later than anything this device saved before, even within one millisecond.
      changedAt: Math.max(Date.now(), favorites.changedAt + 1),
      pending: true,
      starredOnce: true,
      // No list has ever been saved here, so the account may hold one this star must not replace.
      ...((favorites.unmerged || favorites.changedAt === 0) && { unmerged: true as const }),
    };
    writeDeviceFavorites(userId, next);
    set({ favorites: next });
    return added;
  },

  sync: () => {
    const { userId } = get();
    if (!userId) return Promise.resolve();
    return enqueuePreferenceWrite(userId, async () => {
      const server = await userPreferencesService.loadPreferences(userId);
      const inMemory = () => (get().userId === userId ? get().favorites : null);
      const before = freshest(userId, inMemory());
      const account = parseRecord(server.data.showToolFavorites);
      const { device, push } = reconcileFavorites(before, account);
      // Once the account's list is merged in, this is a whole list: saved before it is sent, so an
      // unstar holds even if the account gets it and the answer never comes back. With no account
      // list there is nothing merged yet, and a failed send must leave the stars as additions.
      if (before.unmerged && account) {
        writeDeviceFavorites(userId, device);
        if (get().userId === userId) set({ favorites: device });
      }
      if (push) {
        await userPreferencesService.updatePreferences(userId, {
          data: { showToolFavorites: push },
        });
      }
      syncedUsers.add(userId);
      // A star made while this ran is newer than anything settled here: it stays, still pending.
      const latest = freshest(userId, inMemory());
      // The account now holds these stars, so a newer copy is no longer only additions either.
      const { unmerged: _sent, ...newer } = latest;
      const saved = latest.changedAt > device.changedAt ? newer : { ...device, pending: false };
      writeDeviceFavorites(userId, saved);
      if (get().userId === userId) set({ favorites: saved });
    }).catch(err => reportStoreError('syncShowToolFavorites', 'showToolFavorites', err));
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
    if (userId && event.key === keyFor(userId)) useShowToolFavoritesStore.getState().load(userId);
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/** Whether the launcher should ask the server on opening: once a session, or with a change unsent. */
export function favoritesNeedSync(state: Pick<ShowToolFavoritesState, 'userId' | 'favorites'>) {
  return state.userId !== null && (!syncedUsers.has(state.userId) || state.favorites.pending);
}

/** Test seam: forget which users were read this session. */
export function resetFavoritesSyncForTests(): void {
  syncedUsers.clear();
}
