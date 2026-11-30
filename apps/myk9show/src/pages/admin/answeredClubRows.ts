import type { AnsweredClubAccessRequest } from '@/services/database/club-access-requests';
import { formatShortDate } from '@/lib/format/dates';

/** One read-only row of the Answered view, already in the words shown on screen. */
export interface AnsweredClubRow {
  key: string;
  clubName: string;
  requestedBy: string;
  requestedOn: string;
  /** "Approved" or "Declined", the words the Waiting buttons use. */
  answer: 'Approved' | 'Declined';
  answeredBy: string;
  answeredOn: string;
  note: string | null;
}

export function buildAnsweredClubRows(
  requests: readonly AnsweredClubAccessRequest[]
): AnsweredClubRow[] {
  return requests.map(request => ({
    key: request.id,
    clubName: request.requestedClubName,
    requestedBy: `${request.requesterName} · ${request.requesterEmail}`,
    requestedOn: formatShortDate(request.createdAt),
    answer: request.status === 'approved' ? 'Approved' : 'Declined',
    answeredBy: request.reviewerName,
    answeredOn: formatShortDate(request.reviewedAt),
    note: request.reviewNote,
  }));
}
