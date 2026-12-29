// MYK9-3758: a payment link sent before the desk recorded money can still be paid. Its
// classes are stamped only up to what their entry form owes now; the rest of the charge
// joins the link's other unserved lines and is queued for refund approval.
// Deno-free so it runs under vitest.

import { linesOverFormDue, loadFormDues, type FormDueClient } from '../_shared/formDueCap.ts';

export async function splitPatchesByFormDue<T extends { id: string }>(
  client: FormDueClient,
  patches: readonly T[],
  /** What Stripe charged per entry; an entry it lacks is judged at its stored fee. */
  chargedCentsById: ReadonlyMap<string, number>
): Promise<{ patches: T[]; overDueEntryIds: string[] }> {
  const loaded = await loadFormDues(
    client,
    patches.map(patch => patch.id)
  );
  // Nothing is written yet: a throw answers 5xx and Stripe redelivers.
  if (!loaded.ok) throw new Error(`Could not read what the entry form owes: ${loaded.message}`);
  const over = new Set(
    linesOverFormDue(
      patches.map(({ id }) => ({
        entryId: id,
        cents: chargedCentsById.get(id) ?? loaded.dues.storedCentsByEntryId.get(id) ?? 0,
      })),
      loaded.dues
    )
  );
  return { patches: patches.filter(patch => !over.has(patch.id)), overDueEntryIds: [...over] };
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
