import { create } from 'zustand';
import {
  MAX_PINNED_SHOWS,
  PINNED_SHOWS_KEY,
  readPinnedShowIds,
  writePinnedShowIds,
} from './currentShow';

interface CurrentShowPinState {
  /** The pinned shows' ids, as stored; a closed or cancelled show's pin is ignored. */
  pinnedIds: string[];
  /**
   * Adds a pin, never replacing one. `keep` names the stored pins that still count, so a closed
   * show's leftover pin does not hold a slot.
   */
  pin: (id: string, keep: readonly string[]) => void;
  unpin: (id: string) => void;
}

/**
 * The viewer's override of the automatic pick: pins made on the Home show cards. Shared, so the
 * card and the rail read one value and a pin shows in the rail at once. Per-device, in
 * localStorage; another tab's pin arrives through the storage event.
 */
export const useCurrentShowPinStore = create<CurrentShowPinState>((set, get) => ({
  pinnedIds: readPinnedShowIds(),
  pin: (id, keep) => {
    const current = get().pinnedIds.filter(pinned => keep.includes(pinned));
    if (current.includes(id) || current.length >= MAX_PINNED_SHOWS) return;
    const pinnedIds = [...current, id];
    writePinnedShowIds(pinnedIds);
    set({ pinnedIds });
  },
  unpin: id => {
    const pinnedIds = get().pinnedIds.filter(pinned => pinned !== id);
    writePinnedShowIds(pinnedIds);
    set({ pinnedIds });
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== PINNED_SHOWS_KEY) return;
    useCurrentShowPinStore.setState({ pinnedIds: readPinnedShowIds() });
  });
}
