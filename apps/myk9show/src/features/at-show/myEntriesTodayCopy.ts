/**
 * Plain-language copy for "Your dogs today" that is derived from data, kept
 * pure so the wording is testable without rendering (MYK9-1046).
 */

import { formatTime } from '@/lib/format/dates';

export const SAVED_INFO_NOTICE =
  'Showing saved information. Check-in and running order may be out of date.';

/** `label` names the OTHER class(es) near the front, not "same time"; see `placeRingConflicts`. */
export function formatRingConflictNotice(label: string): string {
  return `Close to going in at more than one ring. Also near the front: ${label}. The ring steward can help.`;
}

/** "updated 12:05 PM" on the trial's clock; the device's own when the zone is unknown. */
export function formatPlaceUpdatedAt(
  updatedAt: number,
  timeZone: string | null | undefined
): string {
  return `updated ${formatTime(new Date(updatedAt), timeZone ?? undefined)}`;
}

/** The big line on a waiting dog's card: dogs in front of it, from the server's place (1 = next). */
export function formatDogsAhead(place: number): string {
  if (place <= 1) return 'Next up';
  const ahead = place - 1;
  return ahead === 1 ? '1 dog ahead' : `${ahead} dogs ahead`;
}

/** The alert line under it: the account's lead setting (`notifyYourTurnLeadDogs`), 1 to 5. */
export function formatAlertLead(leadDogs: number): string {
  return leadDogs <= 1
    ? 'Alert when you are next up'
    : `Alert when you are in the next ${leadDogs}`;
}
