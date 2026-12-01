import { isShowClosedOut } from '@/features/show-workbench/showCloseOutShow';

/**
 * The ONE rule for entry writes on a CLOSED show (owner, 2026-12-01, MYK9-2622, option 1: refused
 * in the app, no database change). Closing the show finishes every class; a write that adds or
 * re-expects a dog (Accept, a late add, an entry put back to Pending) makes the server re-derive
 * that class to `upcoming` under a completed show. So those writes go through Reopen show.
 *
 * Scoring, score corrections, check-in, pulling, withdrawing and rejecting are NOT blocked here:
 * none of them adds an expected dog, and a judge's offline scores may arrive after the close.
 * Same closed predicate as the close-out and Reopen show controls (`isShowClosedOut`).
 */
export type ClosedShowEntryWrite = 'accept' | 'add' | 'status' | 'classChange';

export const CLOSED_SHOW_ACCEPT_REASON = 'Reopen the show to accept entries.';
export const CLOSED_SHOW_ADD_ENTRY_REASON = 'Reopen the show to add a late entry.';
export const CLOSED_SHOW_STATUS_REASON = "Reopen the show to change an entry's status.";

export const CLOSED_SHOW_CLASS_CHANGE_REASON = 'Reopen the show to approve a class change.';

const REASONS: Record<ClosedShowEntryWrite, string> = {
  accept: CLOSED_SHOW_ACCEPT_REASON,
  add: CLOSED_SHOW_ADD_ENTRY_REASON,
  status: CLOSED_SHOW_STATUS_REASON,
  classChange: CLOSED_SHOW_CLASS_CHANGE_REASON,
};

/** Whether the show is closed, from its status; unknown reads as open. */
export function isShowClosedForEntries(status: string | null | undefined): boolean {
  return isShowClosedOut(status);
}

/** Why this write is refused, in words for the secretary; null when the show is open. */
export function getClosedShowEntryBlock(
  isShowClosed: boolean | undefined,
  write: ClosedShowEntryWrite
): string | null {
  return isShowClosed ? REASONS[write] : null;
}

/**
 * The same rule keyed on the entry status a change sets (`entries.entry_status`): Accept re-expects
 * the dog, and Pending puts a dog back for review; every other target (rejected, scratched,
 * withdrawn, waitlist, completed) leaves or never joins the run list and stays allowed.
 */
export function getClosedShowStatusBlock(
  isShowClosed: boolean | undefined,
  target: string
): string | null {
  if (target === 'accepted') return getClosedShowEntryBlock(isShowClosed, 'accept');
  if (target === 'pending') return getClosedShowEntryBlock(isShowClosed, 'status');
  return null;
}
