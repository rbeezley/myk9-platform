import type { ClubAccessRequest } from '@/services/database/club-access-requests';
import type { ClubRegistryNumbers } from '@/utils/clubRegistryNumbers';

/** The slice of a club the waiting list needs. */
export interface WaitingClub {
  id: string;
  name: string;
  createdAt?: string | undefined;
}

/**
 * One row of the Onboarding list: a club waiting for approval, with the pending
 * request that asked for it when there is one. A club made by hand has no request.
 */
export interface WaitingClubRow {
  key: string;
  /** Null only for a legacy request whose club was never created. */
  clubId: string | null;
  name: string;
  request: ClubAccessRequest | null;
  createdAt: string | null;
  /** MYK9-2551: the club was soft-deleted before its request was reviewed; only Decline is left. */
  clubDeleted: boolean;
  /**
   * The numbers to print. The club's own record wins over the request's copy. Undefined for a
   * club with no request, whose numbers the card reads from the club.
   */
  clubNumbers: ClubRegistryNumbers | undefined;
}

/**
 * The club's current numbers win, even when its record holds none. The one exception is a
 * deleted club (the same fact as `clubDeleted`) with an empty record: its numbers went with
 * it, and the request's copy is the only identifier left for the decline. A legacy request
 * with no club also falls back to its own copy.
 */
function numbersFor(request: ClubAccessRequest | null): ClubRegistryNumbers | undefined {
  if (!request) return undefined;
  const club = request.createdClub;
  if (!club) return request.clubNumbers;
  const deleted = Boolean(club.deletedAt);
  return deleted && Object.keys(club.numbers).length === 0 ? request.clubNumbers : club.numbers;
}

const NO_DECLINED_CLUBS: ReadonlySet<string> = new Set();

/**
 * MYK9-2527: one list, one row per club. The unauthorized clubs are the spine; each is
 * joined to its pending request (by `created_club_id`) so a club the requester just made
 * appears once, not once as a request and again as an unauthorized club. A pending request
 * whose club was never created still gets its own row, so no request is dropped.
 *
 * `clubsOnly` (the notification deep link, `?creator=`) shows only the clubs the server
 * returned for that creator, with their requests.
 */
export function buildWaitingClubRows(
  clubs: readonly WaitingClub[],
  requests: readonly ClubAccessRequest[],
  clubsOnly = false,
  declinedClubIds: ReadonlySet<string> = NO_DECLINED_CLUBS
): WaitingClubRow[] {
  const pending = requests.filter(request => request.status === 'pending');
  const requestByClub = new Map<string, ClubAccessRequest>();
  for (const request of pending) {
    if (request.createdClubId && !requestByClub.has(request.createdClubId)) {
      requestByClub.set(request.createdClubId, request);
    }
  }

  // MYK9-2528: a declined club that was kept stays unauthorized but is no longer waiting,
  // unless a new request has been made for it.
  const waiting = clubs.filter(club => requestByClub.has(club.id) || !declinedClubIds.has(club.id));

  const rows: WaitingClubRow[] = waiting.map(club => {
    const request = requestByClub.get(club.id) ?? null;
    return {
      key: club.id,
      clubId: club.id,
      name: club.name,
      request,
      createdAt: request?.createdAt ?? club.createdAt ?? null,
      clubDeleted: false,
      clubNumbers: numbersFor(request),
    };
  });

  if (!clubsOnly) {
    const listed = new Set(clubs.map(club => club.id));
    for (const request of pending) {
      if (request.createdClubId && listed.has(request.createdClubId)) continue;
      // A pending request for a club that is not (or no longer) in the awaiting list.
      rows.push({
        key: `request-${request.id}`,
        clubId: request.createdClubId,
        name: request.requestedClubName,
        request,
        createdAt: request.createdAt,
        clubDeleted: Boolean(request.createdClub?.deletedAt),
        clubNumbers: numbersFor(request),
      });
    }
  }

  // A work queue: the club waiting longest first. A row with no date sorts last.
  return rows.sort((a, b) => {
    const left = a.createdAt ? Date.parse(a.createdAt) : Number.POSITIVE_INFINITY;
    const right = b.createdAt ? Date.parse(b.createdAt) : Number.POSITIVE_INFINITY;
    return left - right;
  });
}
