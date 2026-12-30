/**
 * Raw `entries.entry_status` values the online cart accepts for an existing unpaid entry.
 *
 * Shared by the cart's recovery query and the screens that link to it, so a "Finish payment" link
 * never names an entry the cart would drop. `moved` is a move-up's source, which keeps the money.
 *
 * @module features/payments/cartEntryStatuses
 */
export const RECOVERABLE_ENTRY_STATUSES = [
  'pending',
  'submitted',
  'pending-payment',
  'confirmed',
  'moved',
] as const;

export function isRecoverableEntryStatus(raw: string | null | undefined): boolean {
  return RECOVERABLE_ENTRY_STATUSES.some(status => status === raw);
}
