/**
 * MYK9-2340, Part 3 of docs/plan-cart-server-first.md: which cart line writes are
 * still in flight, and whether a settle re-read is still the newest word.
 *
 * `addItem`, `removeItem` and `clearCart` each start a write here (bumping the
 * cart's revision and its in-flight count) and finish it when their PostgREST
 * call returns. When the count returns to zero, the store re-reads the cart's
 * lines once and replaces its list with them only if no write started since
 * (`isSettleCurrent`). A click made while that re-read is pending bumps the
 * revision, so the stale re-read is dropped and that click's own settle reads
 * again. The database is the truth; this only decides when to ask it.
 */

const revisions = new Map<string, number>();
/**
 * The ids of the writes still in flight on each cart. A write's id is the revision its
 * start produced, so ids rise in start order and "started before" is `<`.
 */
const open = new Map<string, Set<number>>();
/** Checks re-run each time a write finishes; each removes itself once satisfied. */
const settleWaiters = new Set<() => void>();

/** A line write on `cartId` starts. Returns its id and the cart's writes now in flight. */
export function startCartWrite(cartId: string): { id: number; inFlight: number } {
  const id = (revisions.get(cartId) ?? 0) + 1;
  revisions.set(cartId, id);
  const ids = open.get(cartId) ?? new Set<number>();
  ids.add(id);
  open.set(cartId, ids);
  return { id, inFlight: ids.size };
}

/** Write `id` on `cartId` returned (success or failure). Returns the writes still in flight. */
export function finishCartWrite(cartId: string, id: number): number {
  const ids = open.get(cartId);
  ids?.delete(id);
  const count = ids?.size ?? 0;
  if (count === 0) open.delete(cartId);
  for (const check of [...settleWaiters]) check();
  return count;
}

/**
 * Resolves once every write on `cartId` that started BEFORE write `id` has returned
 * (MYK9-2862). An add still inserting has no row on the server yet, so a removal that
 * deleted now would miss it. Writes that start later are not waited for: two removals
 * each waiting for "everything else" would wait on each other forever (Codex round 2).
 * No timeout, on purpose: a write that never returns keeps checkout blocked
 * (`pendingCartWrites`), and so does this wait, which is the safe way to fail.
 */
export function cartWritesBeforeSettled(cartId: string, id: number): Promise<void> {
  return new Promise(resolve => {
    const check = () => {
      for (const other of open.get(cartId) ?? []) if (other < id) return;
      settleWaiters.delete(check);
      resolve();
    };
    settleWaiters.add(check);
    check();
  });
}

/** The writes on `cartId` still in flight. */
export function cartWritesInFlight(cartId: string): number {
  return open.get(cartId)?.size ?? 0;
}

/** The cart's revision: bumped by every line write that starts. */
export function cartRevision(cartId: string): number {
  return revisions.get(cartId) ?? 0;
}

/** True when nothing has started on the cart since `revision` and nothing is in flight. */
export function isSettleCurrent(cartId: string, revision: number): boolean {
  return cartRevision(cartId) === revision && !open.has(cartId);
}

/** Forget every cart's writes (sign-out, account switch). Writes still in flight are dropped by their guard. */
export function resetCartWriteTracking(): void {
  revisions.clear();
  open.clear();
  for (const check of [...settleWaiters]) check();
}
