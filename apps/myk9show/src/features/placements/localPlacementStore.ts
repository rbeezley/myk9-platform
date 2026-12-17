/**
 * MYK9-3130: what this laptop worked out about a class's placements while it had no connection,
 * kept until the server has been asked and has answered. Two things per show, in `localStorage`
 * (small, and read synchronously by the entries read):
 *
 *  - `snapshots`: the placements the laptop showed (and may have printed) for a class, compared
 *    with the server's once it answers;
 *  - `notices`: classes where the server's answer differed, until the secretary dismisses them.
 *
 * Each signed-in account keeps its own snapshots and notices under the show's key, so two accounts
 * on one laptop never see, send or lose each other's (MYK9-3162). What was stored before accounts
 * were tracked belongs to no one until the first signed-in account reads it, which adopts it.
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

/** Every account's work on this show, keyed by account id; `''` holds what no account was recorded for. */
type StoredAccounts = Record<string, LocalPlacementState>;
const UNTAGGED = '';

function cleanState(
  parsed: Partial<LocalPlacementState>,
  userId: string | null
): LocalPlacementState {
  return {
    userId,
    snapshots: parsed.snapshots && typeof parsed.snapshots === 'object' ? parsed.snapshots : {},
    notices: Array.isArray(parsed.notices) ? parsed.notices : [],
  };
}

function parseAccounts(raw: string): StoredAccounts {
  const parsed = JSON.parse(raw) as {
    accounts?: Record<string, Partial<LocalPlacementState>>;
  } & Partial<LocalPlacementState>;
  const accounts: StoredAccounts = {};
  if (parsed.accounts && typeof parsed.accounts === 'object') {
    for (const [id, state] of Object.entries(parsed.accounts)) {
      const clean = cleanState(state ?? {}, id === UNTAGGED ? null : id);
      if (!isLocalPlacementStateEmpty(clean)) accounts[id] = clean;
    }
    return accounts;
  }
  // The first format: one account's state for the whole show.
  const id = typeof parsed.userId === 'string' ? parsed.userId : UNTAGGED;
  const clean = cleanState(parsed, typeof parsed.userId === 'string' ? parsed.userId : null);
  if (!isLocalPlacementStateEmpty(clean)) accounts[id] = clean;
  return accounts;
}

function readAccounts(showId: string): StoredAccounts {
  let raw: string | null | undefined;
  try {
    raw = storage()?.getItem(KEY_PREFIX + showId);
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    return parseAccounts(raw);
  } catch {
    return {};
  }
}

/**
 * Saves every account's work for a show in one write. True when it is on this device (or there was
 * nothing to change); false when it could not be kept, in which case the stored data is untouched.
 */
function persistAccounts(showId: string, accounts: StoredAccounts): boolean {
  const store = storage();
  const empty = Object.keys(accounts).length === 0;
  if (!store) return empty;
  try {
    const before = store.getItem(KEY_PREFIX + showId);
    if (empty) {
      if (before === null) return true;
      store.removeItem(KEY_PREFIX + showId);
    } else {
      const next = JSON.stringify({ accounts });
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

/**
 * What this account has waiting on this laptop. Work stored before accounts were tracked is taken
 * over by the first signed-in account that reads it, but only once that hand-over is saved: if it
 * cannot be saved, nobody is shown it and it stays as it was. Nothing is ever read as another
 * account's.
 */
export function readLocalPlacements(showId: string, userId: string | null): LocalPlacementState {
  if (userId === null) return EMPTY_STATE;
  const accounts = readAccounts(showId);
  const own = accounts[userId];
  if (own) return own;
  const untagged = accounts[UNTAGGED];
  if (!untagged) return EMPTY_STATE;
  const adopted = { ...untagged, userId };
  const { [UNTAGGED]: _taken, ...rest } = accounts;
  return persistAccounts(showId, { ...rest, [userId]: adopted }) ? adopted : EMPTY_STATE;
}

/** Whether any account has anything waiting on this show (a gate for passes that need no account). */
export function hasAnyLocalPlacementWork(showId: string): boolean {
  return Object.keys(readAccounts(showId)).length > 0;
}

export function isLocalPlacementStateEmpty(state: LocalPlacementState): boolean {
  return state.notices.length === 0 && Object.keys(state.snapshots).length === 0;
}

/**
 * Keeps `state` as its account's work, leaving every other account's alone (and work stored for no
 * account, which only a hand-over may take). True when it is on this device (or there was nothing
 * to change); false when it could not be kept.
 */
export function writeLocalPlacements(showId: string, state: LocalPlacementState): boolean {
  const accounts = readAccounts(showId);
  const id = state.userId ?? UNTAGGED;
  if (isLocalPlacementStateEmpty(state)) delete accounts[id];
  else accounts[id] = state;
  return persistAccounts(showId, accounts);
}

export function updateLocalPlacements(
  showId: string,
  userId: string | null,
  change: (state: LocalPlacementState) => LocalPlacementState
): boolean {
  if (userId === null) return false;
  return writeLocalPlacements(showId, { ...change(readLocalPlacements(showId, userId)), userId });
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
  updateLocalPlacements(showId, userId, state => ({
    ...state,
    notices: state.notices.filter(n => n.id !== noticeId),
  }));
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
    return Object.values(readAccounts(showId)).some(state => Boolean(state.snapshots[classId]));
  });
}

/** Any change to any show's waiting placement work, for screens that gate on it. */
export function subscribeAnyLocalPlacements(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}
