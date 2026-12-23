// MYK9-3435: no mail leaves myK9 for a show whose club myK9Show has not approved. A new club's
// founder sets up the club and builds drafts; `can_manage_show` is true there, so every
// function that sends show mail asks this as well. The scheduled runs ask it too: a show
// stays published when its club's approval is revoked. Payment receipts are not gated.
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
