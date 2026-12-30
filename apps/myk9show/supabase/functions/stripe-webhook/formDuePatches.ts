// MYK9-3758: a payment link sent before the desk recorded money can still be paid. Its
// classes are stamped only up to what their entry form owes now; the rest of the charge
// joins the link's other unserved lines and is queued for refund approval.
//
// Two payments on one part-paid form can complete together, and both would read the same
// balance. So when the balance cannot cover every unpaid class on the form, the check and
// the stamps run under the show's money lock, on a balance read inside it. A form that can
// cover them all needs no lock: no order of payments takes it past what it owes.
// Deno-free so it runs under vitest.

import {
  dueCentsForEntry,
  linesOverFormDue,
  loadFormDues,
  type FormDueClient,
  type FormDues,
} from '../_shared/formDueCap.ts';
import { frozenEntryFeeCents } from '../_shared/cartItemPricing.ts';
import { acquireShowMoneyLock, type ShowMoneyLockClient } from '../_shared/showMoneyLock.ts';

export interface FormDueSplit<P> {
  patches: P[];
  overDueEntryIds: string[];
}

interface StampRequest<P> {
  showId: string;
  patches: readonly P[];
  /** What Stripe charged per entry; an entry it lacks is judged at its stored fee. */
  chargedCentsById: ReadonlyMap<string, number>;
}

/** Longer than an edge function can run (400 s), so it never expires under a live holder. */
const LOCK_TTL_MS = 7 * 60 * 1000;
const LOCK_ATTEMPTS = 10;
const LOCK_RETRY_MS = 1000;
const pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

async function split<P extends { id: string }>(
  client: FormDueClient,
  { patches, chargedCentsById }: StampRequest<P>
): Promise<FormDueSplit<P> & { contested: boolean }> {
  const loaded = await loadFormDues(
    client,
    patches.map(patch => patch.id)
  );
  // Nothing is written yet: a throw answers 5xx and Stripe redelivers.
  if (!loaded.ok) throw new Error(`Could not read what the entry form owes: ${loaded.message}`);
  const { dues } = loaded;
  // An entry another delivery stamped since the caller's read is already counted as paid.
  // It passes through: the guarded update leaves it alone and the re-read says by whom.
  const settled = new Set(
    dues.formEntries.filter(entry => entry.payment_status !== 'pending').map(entry => entry.id)
  );
  const over = new Set(
    linesOverFormDue(
      patches
        .filter(({ id }) => !settled.has(id))
        .map(({ id }) => ({
          entryId: id,
          cents: chargedCentsById.get(id) ?? dues.storedCentsByEntryId.get(id) ?? 0,
        })),
      dues
    )
  );
  return {
    patches: patches.filter(patch => !over.has(patch.id)),
    overDueEntryIds: [...over],
    contested: over.size > 0 || patches.some(({ id }) => cannotCoverUnpaid(id, dues)),
  };
}

/** True when the entry's form owes less than its unpaid classes cost together. */
function cannotCoverUnpaid(entryId: string, dues: FormDues): boolean {
  const formId = dues.formIdByEntryId.get(entryId);
  if (!formId) return false;
  const unpaidCents = dues.formEntries
    .filter(
      entry =>
        entry.registration_id === formId &&
        entry.payment_status === 'pending' &&
        entry.deleted_at === null
    )
    .reduce((sum, entry) => sum + (frozenEntryFeeCents(entry) ?? 0), 0);
  return unpaidCents > dueCentsForEntry(entryId, dues);
}

/** Runs `stamp` with the patches the form still owes for, and the ones it does not. */
export async function stampWithinFormDue<P extends { id: string }, T>(
  client: FormDueClient & ShowMoneyLockClient,
  request: StampRequest<P>,
  stamp: (split: FormDueSplit<P>) => Promise<T>,
  wait: (ms: number) => Promise<void> = pause
): Promise<T> {
  const first = await split(client, request);
  if (!first.contested) return stamp(first);

  for (let attempt = 1; ; attempt += 1) {
    const lock = await acquireShowMoneyLock(client, request.showId, {
      holder: 'stripe-webhook',
      ttlMs: LOCK_TTL_MS,
    });
    if (lock.ok) {
      try {
        return await stamp(await split(client, request));
      } finally {
        await lock.release();
      }
    }
    // Nothing is written yet, so giving up is safe: Stripe redelivers.
    if (lock.reason === 'error' || attempt === LOCK_ATTEMPTS) {
      throw new Error(
        `Could not take the money lock for show ${request.showId}: ${lock.message ?? lock.reason}`
      );
    }
    await wait(LOCK_RETRY_MS);
  }
}

/**
 * Checkout lines point at the live move-up destination, while the payment stamp is applied
 * to its original money root. Keep the destination's authoritative line fee available under
 * the root id too, for the balance check and refund arithmetic.
 */
export function addMoneyRootFees(
  feesById: Map<string, number>,
  entryIds: readonly string[],
  rootIds: readonly (string | undefined)[]
): void {
  entryIds.forEach((entryId, index) => {
    const rootId = rootIds[index];
    const fee = feesById.get(entryId);
    if (rootId && fee != null && !feesById.has(rootId)) feesById.set(rootId, fee);
  });
}
