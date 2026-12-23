// MYK9-3435: no mail leaves myK9 for a show whose club myK9Show has not approved. A new club's
// founder sets up the club and builds drafts; `can_manage_show` is true there, so every
// function a signed-in person can use to send show mail asks this as well. The automatic
// drains send only for published shows, which already need an approved club.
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
export function assertClubApproved(club: ClubApprovalEmbed | null | undefined): void {
  if (!club?.authorized_at) throw new HttpError(403, CLUB_NOT_APPROVED_MESSAGE);
}
