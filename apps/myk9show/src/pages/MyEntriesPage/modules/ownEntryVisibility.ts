/**
 * Which of the exhibitor's own entry rows My Shows lists as entries.
 *
 * @module MyEntriesPage/modules/ownEntryVisibility
 */

import { isOpenWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';

export type OwnEntryResultRow = Record<string, unknown> & {
  class_results_released_at?: string | null;
  dog_image_url?: string | null;
  deleted_at?: string | null;
  entry_status?: string | null;
  refund_amount?: number | null;
  refunded_at?: string | null;
  /** Present on BOTH read paths (USER_ENTRIES_SELECT and the replication mapper). */
  show_id?: string | null;
};

/**
 * Keep the historical financial record for a deleted show, but do not expose
 * an individually removed entry as if it were still active. The show
 * tombstone is carried by the nested show relation on the online path and by
 * the replicated show mapper when that relation is available.
 *
 * An open wait-list offer's unpaid entry row is not listed either (MYK9-2811):
 * the "My Waitlist Positions" card is the one place it appears until it is paid,
 * with its claim deadline, Complete payment and Decline. Listed here as well, it
 * read "Paid" and "Pending review" over money nobody had paid, and offered
 * "Pull or withdraw" beside the card's Decline. The row still reaches the money
 * math, which reads every row, so My Payments is unchanged.
 */
export function shouldRenderOwnEntry(row: OwnEntryResultRow): boolean {
  if (isOpenWaitlistOfferEntry(row.entry_status)) return false;
  if (!row.deleted_at) return true;
  const show = row.show as { deleted_at?: string | null } | null | undefined;
  return Boolean(show?.deleted_at);
}
