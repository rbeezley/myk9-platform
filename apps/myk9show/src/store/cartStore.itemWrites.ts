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
const inFlight = new Map<string, number>();
/** Checks re-run each time a write finishes; each removes itself once satisfied. */
const settleWaiters = new Set<() => void>();

/** A line write on `cartId` starts. Returns the cart's writes now in flight. */
export function startCartWrite(cartId: string): number {
  revisions.set(cartId, (revisions.get(cartId) ?? 0) + 1);
  const count = (inFlight.get(cartId) ?? 0) + 1;
  inFlight.set(cartId, count);
  return count;
}

/** A line write on `cartId` returned (success or failure). Returns the writes still in flight. */
export function finishCartWrite(cartId: string): number {
  const count = Math.max(0, (inFlight.get(cartId) ?? 0) - 1);
  if (count === 0) inFlight.delete(cartId);
  else inFlight.set(cartId, count);
  for (const check of [...settleWaiters]) check();
  return count;
}

/**
 * Resolves once at most `atMost` writes on `cartId` are in flight (MYK9-2862). A caller
 * that has started its own write passes 1, so it waits for every write started before it:
 * an add still inserting has no row on the server yet, so a removal that read the lines now
 * would miss it. No timeout, on purpose: a write that never returns keeps checkout blocked
 * (`pendingCartWrites`), and so does this wait, which is the safe way to fail.
 */
export function cartWritesSettled(cartId: string, atMost: number): Promise<void> {
  return new Promise(resolve => {
    const check = () => {
      if (cartWritesInFlight(cartId) > atMost) return;
      settleWaiters.delete(check);
      resolve();
    };
    settleWaiters.add(check);
    check();
  });
}

/** The writes on `cartId` still in flight. */
export function cartWritesInFlight(cartId: string): number {
  return inFlight.get(cartId) ?? 0;
}

/** The cart's revision: bumped by every line write that starts. */
export function cartRevision(cartId: string): number {
  return revisions.get(cartId) ?? 0;
}

/** True when nothing has started on the cart since `revision` and nothing is in flight. */
export function isSettleCurrent(cartId: string, revision: number): boolean {
  return cartRevision(cartId) === revision && !inFlight.has(cartId);
}

/** Forget every cart's writes (sign-out, account switch). Writes still in flight are dropped by their guard. */
export function resetCartWriteTracking(): void {
  revisions.clear();
  inFlight.clear();
  for (const check of [...settleWaiters]) check();
}
