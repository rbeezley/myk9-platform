/**
 * MYK9-3130: what this laptop worked out about a class's placements while it had no connection,
 * kept until the server has been asked and has answered. Three things per show, in `localStorage`
 * (small, and read synchronously by the entries read):
 *
 *  - `flips`: coin flips recorded offline, sent after the scores they were judged against;
 *  - `snapshots`: the placements the laptop showed (and may have printed) for a class, compared
 *    with the server's once it answers;
 *  - `notices`: classes where the server's answer differed, or a flip could not be sent, until the
 *    secretary dismisses them.
 *
 * No React here; `subscribeLocalPlacements` lets a hook re-read after a change.
 */

export type StoredTie = 'unresolved' | 'shared' | null;

export interface SnapshotEntry {
  placement: number | null;
  tie: StoredTie;
  /** "Armband 12, Rex": how the notice names the dog. */
  label: string;
}

export interface ClassSnapshot {
  classId: string;
  className: string;
  entries: Record<string, SnapshotEntry>;
}

/** One tied group's recorded order, with the scores it was judged against. */
export interface StoredFlipOrder {
  /** Entry ids, the dog that won the flip first. */
  entryIds: string[];
  /** `faults|points|time` per entry id when the flip was recorded; a changed score voids it. */
  scores: Record<string, string>;
}

export interface PendingFlip {
  classId: string;
  trialId: string;
  className: string;
  orders: StoredFlipOrder[];
}

export interface PlacementNotice {
  id: string;
  classId: string;
  className: string;
  /** One line per dog or flip, ready to show. */
  lines: string[];
}

export interface LocalPlacementState {
  /** The signed-in account that recorded this; another account never sees or sends it. */
  userId: string | null;
  flips: PendingFlip[];
  snapshots: Record<string, ClassSnapshot>;
  notices: PlacementNotice[];
}

const KEY_PREFIX = 'myk9.localPlacements.v1:';
const CHANGE_EVENT = 'myk9:local-placements-changed';

export const EMPTY_STATE: LocalPlacementState = {
  userId: null,
  flips: [],
  snapshots: {},
  notices: [],
};

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readLocalPlacements(showId: string): LocalPlacementState {
  const raw = storage()?.getItem(KEY_PREFIX + showId);
  if (!raw) return EMPTY_STATE;
  try {
    const parsed = JSON.parse(raw) as Partial<LocalPlacementState>;
    return {
      userId: typeof parsed.userId === 'string' ? parsed.userId : null,
      flips: Array.isArray(parsed.flips) ? parsed.flips : [],
      snapshots: parsed.snapshots && typeof parsed.snapshots === 'object' ? parsed.snapshots : {},
      notices: Array.isArray(parsed.notices) ? parsed.notices : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function isLocalPlacementStateEmpty(state: LocalPlacementState): boolean {
  return (
    state.flips.length === 0 &&
    state.notices.length === 0 &&
    Object.keys(state.snapshots).length === 0
  );
}

export function writeLocalPlacements(showId: string, state: LocalPlacementState): void {
  const store = storage();
  if (!store) return;
  const before = store.getItem(KEY_PREFIX + showId);
  if (isLocalPlacementStateEmpty(state)) {
    if (before === null) return;
    store.removeItem(KEY_PREFIX + showId);
  } else {
    const next = JSON.stringify(state);
    if (next === before) return;
    store.setItem(KEY_PREFIX + showId, next);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { showId } }));
  }
}

export function updateLocalPlacements(
  showId: string,
  change: (state: LocalPlacementState) => LocalPlacementState
): void {
  writeLocalPlacements(showId, change(readLocalPlacements(showId)));
}

export function subscribeLocalPlacements(showId: string, listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    if ((event as CustomEvent<{ showId: string }>).detail?.showId === showId) listener();
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

/** Saves a flip, replacing an earlier unsent one for the same class. */
export function addPendingFlip(showId: string, flip: PendingFlip, userId: string | null): void {
  updateLocalPlacements(showId, state => ({
    ...state,
    userId: state.userId ?? userId,
    flips: [...state.flips.filter(f => f.classId !== flip.classId), flip],
  }));
}

export function dismissPlacementNotice(showId: string, noticeId: string): void {
  updateLocalPlacements(showId, state => ({
    ...state,
    notices: state.notices.filter(n => n.id !== noticeId),
  }));
}

/** The score a flip was judged against; any change to it voids the recorded order. */
export function scoreSignature(entry: {
  faults: number | null;
  points: number | null;
  time: number | null;
}): string {
  return `${entry.faults ?? ''}|${entry.points ?? ''}|${entry.time ?? ''}`;
}

/** Whether the signed-in account may see and send what is stored (an unowned store is open). */
export function ownsLocalPlacements(state: LocalPlacementState, userId: string | null): boolean {
  return state.userId === null || state.userId === userId;
}

/** Removes one sent, refused or dropped tie order from its class's waiting flip. */
export function settleFlipOrder(
  showId: string,
  classId: string,
  order: StoredFlipOrder,
  notice: PlacementNotice | null
): void {
  const key = JSON.stringify(order);
  updateLocalPlacements(showId, state => ({
    ...state,
    flips: state.flips.flatMap(flip => {
      if (flip.classId !== classId) return [flip];
      const orders = flip.orders.filter(o => JSON.stringify(o) !== key);
      return orders.length > 0 ? [{ ...flip, orders }] : [];
    }),
    notices: notice ? [...state.notices, notice] : state.notices,
  }));
}
