/**
 * Constants and small helpers the entries replica layers share (MYK9-2423 split from
 * ReplicatedEntriesTable.ts).
 */
import type { Database } from '@/types/supabase';
import { type ReplicatedEntry } from './ReplicatedEntriesTable.mapper';
import { MOVE_UP_ENTRY_RPC, REVERSE_MOVE_UP_ENTRY_RPC } from './moveUpEntryRpc';
import {
  evaluateWithdrawEligibility,
  type WithdrawEligibility,
} from '@/services/database/entries/withdrawEligibility';
import type { RemoveFromClassKind } from '@/features/registries/withdrawalPolicy';

/** The two move-up server functions, as the generated types name them. */
export type MoveUpRpcName = typeof MOVE_UP_ENTRY_RPC | typeof REVERSE_MOVE_UP_ENTRY_RPC;
export type MoveUpRpcArgs<Fn extends MoveUpRpcName> = Database['public']['Functions'][Fn]['Args'];
export type MoveUpRpcReturns<Fn extends MoveUpRpcName> =
  Database['public']['Functions'][Fn]['Returns'];

/**
 * MYK9-535: SECURITY DEFINER RPC that lets the person who owns an entry (dog
 * owner / co-owner / listed handler) withdraw it themselves.
 *
 * The `entries_update` RLS policy admits only `can_manage_show(show_id)`, so an
 * exhibitor's direct UPDATE matches 0 rows.
 *
 * ONLINE-ONLY, BY DESIGN — and deliberately NOT routed through the
 * MutationManager queue the ringside RPC uses. Withdrawal is pre-show by
 * definition (the RPC refuses a checked-in or in-ring entry), so it is not a
 * show-day offline flow, and it is money-adjacent: an optimistic local write
 * would report a withdrawal the server may refuse. The first attempt at this
 * DID queue optimistically and tried to undo the row on an authorization
 * failure; that revert could never fire, because `setOnce` refuses to overwrite
 * a locally-dirty row with a clean server value — exactly the guard that
 * protects offline scoring. The entry then read "withdrawn" forever while the
 * fee was still owed. The fix is not a better revert: it is not writing
 * optimistically at all. The call awaits the server, then stores the CONFIRMED
 * row clean.
 */
export const WITHDRAW_OWN_ENTRY_RPC = 'withdraw_own_entry';

export const ENTRIES_REPLICATION_PAGE_SIZE = 1000;
const RECEIPT_REFERENCE_REFRESH_VERSION = 1;
const RECEIPT_REFERENCE_REFRESH_KEY = 'myk9:entries:receipt-reference-refresh';

function receiptReferenceRefreshStorageKey(showId: string, principalId: string): string {
  return `${RECEIPT_REFERENCE_REFRESH_KEY}:v${RECEIPT_REFERENCE_REFRESH_VERSION}:${principalId}:${showId}`;
}

export function hasReceiptReferenceRefresh(showId: string, principalId: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  return (
    localStorage.getItem(receiptReferenceRefreshStorageKey(showId, principalId)) === 'complete'
  );
}

export function markReceiptReferenceRefresh(showId: string, principalId: string): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(receiptReferenceRefreshStorageKey(showId, principalId), 'complete');
}

/**
 * Project a replicated entry onto the withdraw predicate's input.
 *
 * The ORDER's payment status is deliberately NOT supplied. `rowToEntry` maps
 * `payment_status` only, so the replicated row has no order status to give — and
 * the RPC's own guard reads `entries.payment_status`, nothing else. Feeding an
 * order status in would let the client and the server disagree in the dangerous
 * direction: entry `paid_by_check` + order `pending` resolves to pending, so the
 * client would ALLOW a withdrawal the RPC refuses. The predicate keeps the
 * optional argument for callers that genuinely hold an order (its MYK9-495 unit
 * case pins that behaviour); this path is not one of them.
 */
export function withdrawEligibilityOf(
  entry: ReplicatedEntry,
  kind: RemoveFromClassKind = 'withdraw'
): WithdrawEligibility {
  return evaluateWithdrawEligibility({
    kind,
    entryStatus: entry.entryStatus ?? entry.entry_status,
    paymentStatus: entry.paymentStatus,
    checkInStatus: entry.checkInStatus ?? entry.check_in_status,
    isInRing: entry.isInRing ?? entry.is_in_ring,
    isScored: entry.isScored ?? entry.is_scored,
    deletedAt: entry.deletedAt ?? entry.deleted_at,
  });
}

/**
 * MYK9-1766: `check_in_pulled_by` is stamped by the server when a pull is flagged. A local write
 * that CHANGES the check-in status makes the replica's copy of that stamp stale, and the upload
 * acknowledgement marks the row `synced` without refreshing it. Null it on the LOCAL row only
 * (never in an upload payload: the column is server-owned); the next download restores the
 * server's value (ENTRY_SERVER_OWNED_FIELDS makes that overwrite conflict-free).
 */
export function clearStalePullSource(
  current: ReplicatedEntry,
  next: Partial<ReplicatedEntry>
): Partial<ReplicatedEntry> {
  const nextStatus = next.checkInStatus ?? next.check_in_status;
  if (nextStatus === undefined) return {};
  const currentStatus = current.checkInStatus ?? current.check_in_status;
  if (nextStatus === currentStatus) return {};
  return { checkInPulledBy: null, check_in_pulled_by: null } as Partial<ReplicatedEntry>;
}

/**
 * MYK9-3567: the statuses of an entry nobody has accepted. The same list as
 * `stamp_entry_withdrawn_at()` in the database, which decides the stored value.
 */
export const NEVER_ACCEPTED_ENTRY_STATUSES: ReadonlySet<string> = new Set([
  'no-status',
  'draft',
  'submitted',
  'waitlisted',
  'paid',
  'pending-payment',
  'promotion-expired',
  'not_accepted',
]);

const hasLeft = (status: string | undefined): boolean =>
  status === 'withdrawn' || status === 'scratched';

/**
 * MYK9-3567: what the server's trigger will stamp for a status write, for the LOCAL row only
 * (never in an upload payload: the column is server-owned), so a report printed before the write
 * uploads already leaves a never-accepted entry out, and counts one that was put back.
 *
 * A dog already flagged `pulled` may have been checked in first. Only the server knows
 * (`check_in_status_before_pull`), so it stays counted here until the server's value downloads.
 */
export function leftBeforeAcceptancePatch(
  current: ReplicatedEntry,
  next: Partial<ReplicatedEntry>
): Partial<ReplicatedEntry> {
  const nextStatus = next.entryStatus ?? next.entry_status ?? next.status;
  if (nextStatus === undefined) return {};
  const currentStatus = current.entryStatus ?? current.entry_status ?? current.status;
  if (hasLeft(nextStatus) && hasLeft(currentStatus)) return {};
  const checkIn = current.checkInStatus ?? current.check_in_status ?? 'no-status';
  const value =
    hasLeft(nextStatus) &&
    NEVER_ACCEPTED_ENTRY_STATUSES.has(currentStatus ?? '') &&
    checkIn === 'no-status';
  return { leftBeforeAcceptance: value, left_before_acceptance: value };
}
