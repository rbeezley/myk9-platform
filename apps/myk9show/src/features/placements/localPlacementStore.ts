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
  /** Identifies this save; a re-recorded order for the same dogs is a different save. */
  id?: string;
  /** Entry ids, the dog that won the flip first. */
  entryIds: string[];
  /** `faults|points|time` per entry id when the flip was recorded; a changed score voids it. */
  scores: Record<string, string>;
  /**
   * The order myK9Show held for these dogs when the flip was first recorded here: null when the
   * tie was still waiting for a flip. A correction is sent only while myK9Show still holds it.
   */
  baseline?: string[] | null;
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
      flips: Array.isArray(parsed.flips) ? parsed.flips : [],
      snapshots: parsed.snapshots && typeof parsed.snapshots === 'object' ? parsed.snapshots : {},
      notices: Array.isArray(parsed.notices) ? parsed.notices : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

/**
 * Orders an online flip has replaced on the server. Kept in memory as well as in storage, so an
 * older order whose removal could not be written is never shown or sent over the newer one.
 */
const RETIRED_SESSION_KEY = 'myk9.localPlacements.retired.v1';
function loadRetired(): Set<string> {
  try {
    const raw =
      typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(RETIRED_SESSION_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter(k => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}
/** Also kept in this tab's session storage (its own quota), so a reload cannot bring one back. */
const retiredOrders = loadRetired();
function rememberRetired(key: string): void {
  retiredOrders.add(key);
  try {
    sessionStorage.setItem(RETIRED_SESSION_KEY, JSON.stringify([...retiredOrders]));
  } catch {
    // Memory still holds it for this page load.
  }
}
let orderCounter = 0;
const orderKey = (showId: string, classId: string, order: StoredFlipOrder) =>
  `${showId}|${classId}|${order.id ?? JSON.stringify(order)}`;

/** What is waiting on this laptop: the stored state without any order already replaced online. */
export function readLocalPlacements(showId: string): LocalPlacementState {
  const stored = readStored(showId);
  if (retiredOrders.size === 0) return stored;
  return {
    ...stored,
    flips: stored.flips.flatMap(flip => {
      const orders = flip.orders.filter(o => !retiredOrders.has(orderKey(showId, flip.classId, o)));
      return orders.length > 0 ? [{ ...flip, orders }] : [];
    }),
  };
}

export function isLocalPlacementStateEmpty(state: LocalPlacementState): boolean {
  return (
    state.flips.length === 0 &&
    state.notices.length === 0 &&
    Object.keys(state.snapshots).length === 0
  );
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

export type AddFlipResult = 'saved' | 'no-account' | 'not-yours' | 'not-kept';

/**
 * Saves a flip, replacing an earlier unsent one for the same tied dogs. Fails closed: with no
 * signed-in account known, or while another account's work waits on this laptop, nothing is saved.
 */
export function addPendingFlip(
  showId: string,
  flip: PendingFlip,
  userId: string | null
): AddFlipResult {
  const current = readLocalPlacements(showId);
  if (userId === null) return 'no-account';
  if (!ownsLocalPlacements(current, userId)) return 'not-yours';
  const sameDogs = (order: StoredFlipOrder) =>
    flip.orders.some(o => o.entryIds.some(id => order.entryIds.includes(id)));
  const kept = current.flips
    .filter(f => f.classId === flip.classId)
    .flatMap(f => f.orders.filter(order => !sameDogs(order)));
  orderCounter += 1;
  const replaced = current.flips
    .filter(f => f.classId === flip.classId)
    .flatMap(f => f.orders.filter(sameDogs));
  const fresh = flip.orders.map((o, i) => {
    // Re-recording over a queued order keeps the baseline of the first one: what myK9Show holds.
    const earlier = replaced.find(r => r.entryIds.some(id => o.entryIds.includes(id)));
    return {
      ...o,
      baseline: earlier ? (earlier.baseline ?? null) : (o.baseline ?? null),
      id: o.id ?? `${Date.now()}-${orderCounter}-${i}`,
    };
  });
  const merged: PendingFlip = { ...flip, orders: [...kept, ...fresh] };
  const ok = writeLocalPlacements(showId, {
    ...current,
    userId,
    flips: [...current.flips.filter(f => f.classId !== flip.classId), merged],
  });
  return ok ? 'saved' : 'not-kept';
}

/** True while the order is still waiting to be sent: stored, and not replaced since. */
export function isFlipOrderQueued(
  showId: string,
  classId: string,
  order: StoredFlipOrder
): boolean {
  const key = JSON.stringify(order);
  return readLocalPlacements(showId).flips.some(
    flip => flip.classId === classId && flip.orders.some(o => JSON.stringify(o) === key)
  );
}

/**
 * An online coin flip replaces any queued order for the same dogs, so it can never replay over
 * it. The order disappears at once (from the overlay, the Release gate and reconnecting); false
 * means its removal from storage could not be written yet, and `purgeRetiredOrders` retries it.
 */
export function retireFlipOrders(
  showId: string,
  classId: string,
  groups: readonly (readonly string[])[]
): boolean {
  const ids = new Set(groups.flat());
  for (const flip of readStored(showId).flips) {
    if (flip.classId !== classId) continue;
    for (const order of flip.orders) {
      if (order.entryIds.some(id => ids.has(id))) {
        rememberRetired(orderKey(showId, classId, order));
      }
    }
  }
  return purgeRetiredOrders(showId);
}

/** Writes the state without retired orders; false while storage still refuses it. */
export function purgeRetiredOrders(showId: string): boolean {
  if (retiredOrders.size === 0) return true;
  const stored = readStored(showId);
  const present = stored.flips.some(flip =>
    flip.orders.some(o => retiredOrders.has(orderKey(showId, flip.classId, o)))
  );
  if (!present) return true;
  return writeLocalPlacements(showId, readLocalPlacements(showId));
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
 * Whether any account's coin flip or comparison for this class is still waiting on this laptop.
 * Posting results waits for it: the server may still hold the older winner.
 */
export function classHasPendingPlacementWork(classId: string): boolean {
  return localPlacementShowIds().some(showId => {
    const state = readLocalPlacements(showId);
    return state.flips.some(f => f.classId === classId) || Boolean(state.snapshots[classId]);
  });
}

/** Any change to any show's waiting placement work, for screens that gate on it. */
export function subscribeAnyLocalPlacements(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}

/** The score a flip was judged against; any change to it voids the recorded order. */
export function scoreSignature(entry: {
  faults: number | null;
  points: number | null;
  time: number | null;
}): string {
  return `${entry.faults ?? ''}|${entry.points ?? ''}|${entry.time ?? ''}`;
}

/** Whether the signed-in account may see and send what is stored. Nothing stored is anyone's. */
export function ownsLocalPlacements(state: LocalPlacementState, userId: string | null): boolean {
  if (isLocalPlacementStateEmpty(state)) return true;
  return userId !== null && state.userId === userId;
}

/** Removes one sent, refused or dropped tie order from its class's waiting flip. */
export function settleFlipOrder(
  showId: string,
  classId: string,
  order: StoredFlipOrder,
  notice: PlacementNotice | null
): boolean {
  const key = JSON.stringify(order);
  return updateLocalPlacements(showId, state => ({
    ...state,
    flips: state.flips.flatMap(flip => {
      if (flip.classId !== classId) return [flip];
      const orders = flip.orders.filter(o => JSON.stringify(o) !== key);
      return orders.length > 0 ? [{ ...flip, orders }] : [];
    }),
    notices: notice ? [...state.notices, notice] : state.notices,
  }));
}
