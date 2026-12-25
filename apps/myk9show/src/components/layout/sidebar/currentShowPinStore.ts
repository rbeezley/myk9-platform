import { create } from 'zustand';
import { createSyncedIdListStorage } from '@/services/preferences/syncedIdListStorage';
import {
  cleanIds,
  EMPTY_ID_LIST,
  unionIds,
  type DeviceIdList,
} from '@/services/preferences/syncedIdList';
import { reportStoreError } from '@/utils/standardizedErrorHandler';
import { MAX_PINNED_SHOWS } from './currentShow';

/**
 * Where pins were kept when they belonged to a device, not a person (MYK9-1490, MYK9-3561). Carried
 * into the account once by `adoptDevicePins`.
 */
const DEVICE_PINS_KEY = 'myk9:current-show-choice';

const storage = createSyncedIdListStorage('myk9-pinned-shows', 'pinnedShows');

interface CurrentShowPinState {
  /** Whose pins are loaded; null when no account is signed in. */
  userId: string | null;
  list: DeviceIdList;
  /** The pinned shows' ids, as saved; a closed or cancelled show's pin is ignored. */
  pinnedIds: string[];
  /** Loads this person's pins from this device; another person's are dropped. */
  load: (userId: string | null) => void;
  /**
   * Adds a pin, never replacing one. `keep` names the saved pins that still count, so a closed
   * show's leftover pin does not hold a slot.
   */
  pin: (id: string, keep: readonly string[]) => void;
  unpin: (id: string) => void;
  /**
   * Moves this device's old pins, which name no owner, to the signed-in person, once their account
   * has been read: the account's pins stay, and these fill what room is left. Only pins for a show
   * they manage (`openIds`) move; the first of two managers of one show to sign in takes them.
   */
  adoptDevicePins: (openIds: readonly string[], closedIds: readonly string[]) => void;
  /** Settles this device's pins with the account's; a failure leaves the change pending. */
  sync: (closedIds: readonly string[]) => Promise<void>;
}

const holding = (list: DeviceIdList) => ({ list, pinnedIds: list.ids });

function readDevicePins(): string[] {
  try {
    return cleanIds((window.localStorage.getItem(DEVICE_PINS_KEY) ?? '').split(','));
  } catch {
    return [];
  }
}

function writeDevicePins(ids: readonly string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(DEVICE_PINS_KEY);
    else window.localStorage.setItem(DEVICE_PINS_KEY, ids.join(','));
  } catch {
    // A lost memory only means the rail falls back to the automatic pick.
  }
}

/**
 * The viewer's override of the automatic pick: pins made on the Home show cards. Shared, so the
 * card and the rail read one value and a pin shows in the rail at once. Saved on the device under
 * the person's id (offline, and apart on a shared computer) and in their account preferences, so
 * the same pins appear on their other devices (MYK9-3563).
 */
export const useCurrentShowPinStore = create<CurrentShowPinState>((set, get) => ({
  userId: null,
  ...holding(EMPTY_ID_LIST),

  load: userId => {
    if (get().userId === userId) return;
    set({ userId, ...holding(userId ? storage.read(userId) : EMPTY_ID_LIST) });
  },

  pin: (id, keep) => {
    const { userId } = get();
    if (!userId) return;
    const from = storage.freshest(userId, get().list);
    const current = from.ids.filter(pinned => keep.includes(pinned));
    if (current.includes(id) || current.length >= MAX_PINNED_SHOWS) return;
    // A pin not shown here (its show has not reached this device) keeps any room left over.
    const unseen = from.ids.filter(pinned => !keep.includes(pinned));
    const ids = [...current, id, ...unseen].slice(0, MAX_PINNED_SHOWS);
    set(holding(storage.change(userId, from, ids)));
  },

  unpin: id => {
    const { userId } = get();
    if (!userId) return;
    const from = storage.freshest(userId, get().list);
    const ids = from.ids.filter(pinned => pinned !== id);
    set(holding(storage.change(userId, from, ids)));
  },

  adoptDevicePins: (openIds, closedIds) => {
    const { userId } = get();
    if (!userId || !storage.hasRead(userId)) return;
    const devicePins = readDevicePins();
    const mine = devicePins.filter(id => openIds.includes(id));
    if (mine.length === 0) return;
    const from = storage.freshest(userId, get().list);
    const kept = from.ids.filter(id => !closedIds.includes(id));
    const ids = unionIds(kept, mine).slice(0, MAX_PINNED_SHOWS);
    if (ids.some(id => !from.ids.includes(id))) {
      set(holding(storage.change(userId, from, ids)));
    }
    // The old copy goes only once the new one is really saved (storage can be full).
    const saved = storage.read(userId).ids;
    if (ids.some(id => !saved.includes(id))) return;
    writeDevicePins(devicePins.filter(id => !mine.includes(id)));
  },

  sync: closedIds => {
    const { userId } = get();
    if (!userId) return Promise.resolve();
    return storage
      .sync(userId, {
        inMemory: () => (get().userId === userId ? get().list : null),
        apply: list => {
          if (get().userId === userId) set(holding(list));
        },
        // Pins made here before the account was read are the newest choice, so they come first.
        mergeIds: (account, device) =>
          unionIds(device, account)
            .filter(id => !closedIds.includes(id))
            .slice(0, MAX_PINNED_SHOWS),
      })
      .catch(err => reportStoreError('syncPinnedShows', 'pinnedShows', err));
  },
}));

/** Whether to ask the account: once a session, or with a pin change unsent. */
export function pinsNeedSync(state: Pick<CurrentShowPinState, 'userId' | 'list'>): boolean {
  return state.userId !== null && storage.needsSync(state.userId, state.list);
}

/** Test seam: forget which users were read this session. */
export const resetPinSyncForTests = storage.reset;

if (typeof window !== 'undefined') {
  // Another tab's pin arrives through the storage event.
  window.addEventListener('storage', event => {
    const { userId, list } = useCurrentShowPinStore.getState();
    if (!userId || event.key !== storage.keyFor(userId)) return;
    useCurrentShowPinStore.setState(holding(storage.freshest(userId, list)));
  });
}
