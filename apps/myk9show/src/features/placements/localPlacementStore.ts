/**
 * MYK9-3130: what this laptop worked out about a class's placements while it had no connection,
 * kept until the server has been asked and has answered. Two things per show, in `localStorage`
 * (small, and read synchronously by the entries read):
 *
 *  - `snapshots`: the placements the laptop showed (and may have printed) for a class, compared
 *    with the server's once it answers;
 *  - `notices`: classes where the server's answer differed, until the secretary dismisses them.
 *
 * Coin flips are not kept here: recording one needs a connection.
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
  /** The class stopped being complete after this was recorded (MYK9-3162): no results to show. */
  reopened?: boolean;
}

export interface PlacementNotice {
  id: string;
  classId: string;
  className: string;
  /** One line per dog, ready to show. */
  lines: string[];
}

export interface LocalPlacementState {
  /** The signed-in account that recorded this; another account never sees or sends it. */
  userId: string | null;
  snapshots: Record<string, ClassSnapshot>;
  notices: PlacementNotice[];
}

const KEY_PREFIX = 'myk9.localPlacements.v1:';
const CHANGE_EVENT = 'myk9:local-placements-changed';

export const EMPTY_STATE: LocalPlacementState = {
  userId: null,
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

function readStored(showId: string): LocalPlacementState {
  let raw: string | null | undefined;
  try {
    raw = storage()?.getItem(KEY_PREFIX + showId);
  } catch {
    return EMPTY_STATE;
  }
  if (!raw) return EMPTY_STATE;
  try {
    const parsed = JSON.parse(raw) as Partial<LocalPlacementState>;
    return {
      userId: typeof parsed.userId === 'string' ? parsed.userId : null,
      snapshots: parsed.snapshots && typeof parsed.snapshots === 'object' ? parsed.snapshots : {},
      notices: Array.isArray(parsed.notices) ? parsed.notices : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

/** What is waiting on this laptop. */
export function readLocalPlacements(showId: string): LocalPlacementState {
  return readStored(showId);
}

export function isLocalPlacementStateEmpty(state: LocalPlacementState): boolean {
  return state.notices.length === 0 && Object.keys(state.snapshots).length === 0;
}

/** True when the state is on this device (or there was nothing to change); false when it could not be kept. */
export function writeLocalPlacements(showId: string, state: LocalPlacementState): boolean {
  const store = storage();
  if (!store) return isLocalPlacementStateEmpty(state);
  try {
    const before = store.getItem(KEY_PREFIX + showId);
    if (isLocalPlacementStateEmpty(state)) {
      if (before === null) return true;
      store.removeItem(KEY_PREFIX + showId);
    } else {
      const next = JSON.stringify(state);
      if (next === before) return true;
      store.setItem(KEY_PREFIX + showId, next);
    }
  } catch {
    // Storage full or blocked: the caller decides whether that matters.
    return false;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { showId } }));
  }
  return true;
}

export function updateLocalPlacements(
  showId: string,
  change: (state: LocalPlacementState) => LocalPlacementState
): boolean {
  return writeLocalPlacements(showId, change(readLocalPlacements(showId)));
}

export function subscribeLocalPlacements(showId: string, listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    if ((event as CustomEvent<{ showId: string }>).detail?.showId === showId) listener();
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export function dismissPlacementNotice(
  showId: string,
  noticeId: string,
  userId: string | null
): void {
  updateLocalPlacements(showId, state =>
    ownsLocalPlacements(state, userId)
      ? { ...state, notices: state.notices.filter(n => n.id !== noticeId) }
      : state
  );
}

function localPlacementShowIds(): string[] {
  const store = storage();
  if (!store) return [];
  const ids: string[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(KEY_PREFIX)) ids.push(key.slice(KEY_PREFIX.length));
    }
  } catch {
    return [];
  }
  return ids;
}

/**
 * Whether any account's placement comparison for this class is still waiting on this laptop.
 * Posting results waits for it: the server may still hold different placements.
 */
export function classHasPendingPlacementWork(classId: string): boolean {
  return localPlacementShowIds().some(showId => {
    const state = readLocalPlacements(showId);
    return Boolean(state.snapshots[classId]);
  });
}

/** Any change to any show's waiting placement work, for screens that gate on it. */
export function subscribeAnyLocalPlacements(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}

/** Whether the signed-in account may see and send what is stored. Nothing stored is anyone's. */
export function ownsLocalPlacements(state: LocalPlacementState, userId: string | null): boolean {
  if (isLocalPlacementStateEmpty(state)) return true;
  return userId !== null && state.userId === userId;
}
