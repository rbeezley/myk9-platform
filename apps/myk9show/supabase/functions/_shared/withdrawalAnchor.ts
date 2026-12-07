// Which row's withdrawn_at judges the refund cutoff for a policy-snapshot refund
// (MYK9-2441).
//
// The refund is issued against the money root, the row that holds the payment
// and the policy snapshot. But `stamp_entry_withdrawn_at` stamps withdrawn_at on
// the row whose status became withdrawn or scratched. For a moved-up dog that is
// the destination, not the root, so the root's withdrawn_at stays NULL.
//
// The dialog therefore names the row that was withdrawn. It is trusted only if
// following moved_from_entry_id from it reaches the posted root, so a caller
// cannot borrow another entry's earlier withdrawal date to win a full refund.
//
// Deno-free so it runs under vitest: the edge function passes a fetcher that
// wraps its service-role client.

/** Same cap as features/financial/moneyRoot.ts MONEY_ROOT_MAX_DEPTH. */
export const WITHDRAWAL_ANCHOR_MAX_HOPS = 16;

export type WithdrawalAnchorRow = {
  id: string;
  moved_from_entry_id: string | null;
  withdrawn_at: string | null;
};

export const WITHDRAWAL_ANCHOR_COLUMNS = 'id, moved_from_entry_id, withdrawn_at';

/** `select(WITHDRAWAL_ANCHOR_COLUMNS).eq('id', id).maybeSingle()` on `entries`. */
export type FetchWithdrawalAnchorRow = (
  id: string
) => Promise<{ data: WithdrawalAnchorRow | null; error: { message: string } | null }>;

export type WithdrawalAnchorResult =
  | { ok: true; withdrawnAt: string | null }
  | { ok: false; error: 'withdrawn_entry_mismatch' | 'withdrawn_entry_lookup_failed' };

export async function resolveWithdrawalAnchor(input: {
  moneyRootId: string;
  /** The posted root's own withdrawn_at, already read by the caller. */
  rootWithdrawnAt: string | null;
  /** The row the secretary refunded from; absent or equal to the root for a plain entry. */
  withdrawnEntryId?: string | null | undefined;
  fetchRow: FetchWithdrawalAnchorRow;
}): Promise<WithdrawalAnchorResult> {
  const { moneyRootId, rootWithdrawnAt, withdrawnEntryId, fetchRow } = input;
  if (!withdrawnEntryId || withdrawnEntryId === moneyRootId) {
    return { ok: true, withdrawnAt: rootWithdrawnAt };
  }

  const first = await fetchRow(withdrawnEntryId);
  if (first.error) return { ok: false, error: 'withdrawn_entry_lookup_failed' };
  if (!first.data) return { ok: false, error: 'withdrawn_entry_mismatch' };

  const withdrawnAt = first.data.withdrawn_at ?? null;
  const seen = new Set<string>([first.data.id]);
  let parentId = first.data.moved_from_entry_id;

  for (let hop = 0; hop < WITHDRAWAL_ANCHOR_MAX_HOPS; hop += 1) {
    if (!parentId || seen.has(parentId)) break;
    if (parentId === moneyRootId) return { ok: true, withdrawnAt };
    seen.add(parentId);
    const parent = await fetchRow(parentId);
    if (parent.error) return { ok: false, error: 'withdrawn_entry_lookup_failed' };
    if (!parent.data) break;
    parentId = parent.data.moved_from_entry_id;
  }

  return { ok: false, error: 'withdrawn_entry_mismatch' };
}
