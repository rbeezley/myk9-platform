// MYK9-3435: which show mail needs an approved club. This is the one statement of the rule.
//
//   Needs approval: anything about a show that staff send, or a scheduled run sends, to other
//     people (decisions, results, messages, reminders, confirmations, packets, judge records,
//     follow alerts, staff sending someone their receipt). The scheduled runs ask too, because
//     a show stays published when its club's approval is revoked.
//   Always sent: the receipt for a person's own submission or payment (and the retry of one),
//     and notices to the club's own staff or from the platform itself.
//
// `can_manage_show` is true for the founder of an unapproved club, so staff senders ask this as
// well. Follow alerts ask it in SQL (`claim_club_follow_alerts`).
//
// Deno-free so the send functions' tests load it.

import { HttpError } from './http/responses.ts';

export const CLUB_NOT_APPROVED_MESSAGE =
  "myK9Show hasn't approved this club yet, so email for its shows can't be sent.";

/** The `clubs(authorized_at)` embed on a show row. */
export interface ClubApprovalEmbed {
  authorized_at?: string | null;
}

/** Fails closed: a missing embed or club reads as not approved. */
export function isShowClubApproved(
  club: ClubApprovalEmbed | ClubApprovalEmbed[] | null | undefined
): boolean {
  return !!(Array.isArray(club) ? club[0] : club)?.authorized_at;
}

export function assertClubApproved(club: ClubApprovalEmbed | null | undefined): void {
  if (!isShowClubApproved(club)) throw new HttpError(403, CLUB_NOT_APPROVED_MESSAGE);
}

/**
 * A receipt for the registrant's own submission, and the sweep's retry of one, always go.
 * Staff sending one to somebody else is outside mail.
 */
export function assertReceiptAllowed(
  sender: { isSweep: boolean; isOwner: boolean },
  club: ClubApprovalEmbed | null | undefined
): void {
  if (!sender.isSweep && !sender.isOwner) assertClubApproved(club);
}
