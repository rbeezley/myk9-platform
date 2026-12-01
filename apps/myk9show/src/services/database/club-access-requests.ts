import { supabase } from './supabaseClient';
import {
  normalizeClubRegistryNumbers,
  type ClubRegistryNumbers,
} from '@/utils/clubRegistryNumbers';

export type ClubAccessRequestStatus = 'pending' | 'approved' | 'denied';

export interface ClubAccessRequest {
  id: string;
  requesterPersonId: string;
  requesterName: string;
  requesterEmail: string;
  requestedClubName: string;
  requestedClubWebsite: string | null;
  requestNote: string | null;
  clubNumbers: ClubRegistryNumbers;
  status: ClubAccessRequestStatus;
  approvedClubId: string | null;
  /** MYK9-2046: the club the home page form already created, waiting for approval. */
  createdClubId: string | null;
  createdAt: string;
  reviewNote: string | null;
  /** MYK9-2551: the club as it is now, read with the request. Absent when no club was created. */
  createdClub?: { deletedAt: string | null; numbers: ClubRegistryNumbers } | null;
}

interface ClubAccessRequestDbRow {
  id: string;
  requester_person_id: string;
  requested_club_name: string;
  requested_club_website: string | null;
  request_note: string | null;
  club_numbers?: Record<string, string | null> | null;
  status: string;
  approved_club_id: string | null;
  created_club_id?: string | null;
  created_at: string;
  review_note: string | null;
  created_club?: {
    deleted_at: string | null;
    club_registry_numbers: { organization: string; number: string | null }[] | null;
  } | null;
  requester:
    | { first_name: string | null; last_name: string | null; email: string | null }
    | { first_name: string | null; last_name: string | null; email: string | null }[]
    | null;
}

function mapClubAccessRequest(row: ClubAccessRequestDbRow): ClubAccessRequest {
  const requester = Array.isArray(row.requester) ? row.requester[0] : row.requester;
  return {
    id: row.id,
    requesterPersonId: row.requester_person_id,
    requesterName:
      [requester?.first_name, requester?.last_name].filter(Boolean).join(' ') ||
      'Unknown requester',
    requesterEmail: requester?.email ?? 'No email on file',
    requestedClubName: row.requested_club_name,
    requestedClubWebsite: row.requested_club_website,
    requestNote: row.request_note,
    clubNumbers: normalizeClubRegistryNumbers(row.club_numbers),
    status: row.status as ClubAccessRequestStatus,
    approvedClubId: row.approved_club_id,
    createdClubId: row.created_club_id ?? null,
    createdAt: row.created_at,
    reviewNote: row.review_note,
    createdClub: row.created_club
      ? {
          deletedAt: row.created_club.deleted_at,
          numbers: normalizeClubRegistryNumbers(
            Object.fromEntries(
              (row.created_club.club_registry_numbers ?? []).map(entry => [
                entry.organization,
                entry.number,
              ])
            )
          ),
        }
      : null,
  };
}

export async function getPendingClubAccessRequests(): Promise<ClubAccessRequest[]> {
  const { data, error } = await supabase
    .from('club_access_requests')
    .select(
      '*, requester:people!club_access_requests_requester_person_id_fkey(first_name,last_name,email), created_club:clubs!club_access_requests_created_club_id_fkey(deleted_at,club_registry_numbers(organization,number))'
    )
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return ((data ?? []) as unknown as ClubAccessRequestDbRow[]).map(mapClubAccessRequest);
}

/** MYK9-2530: a request that has been answered, with who answered it. Read-only. */
export interface AnsweredClubAccessRequest {
  id: string;
  requesterName: string;
  requesterEmail: string;
  requestedClubName: string;
  status: 'approved' | 'denied';
  createdAt: string;
  reviewedAt: string | null;
  /** Plain fallback when the reviewer's person row was deleted. */
  reviewerName: string;
  reviewNote: string | null;
}

interface PersonEmbed {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
}

interface AnsweredRequestDbRow {
  id: string;
  requested_club_name: string;
  status: string;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  requester: PersonEmbed | PersonEmbed[] | null;
  reviewer: PersonEmbed | PersonEmbed[] | null;
}

function oneOf<T>(value: T | T[] | null): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

function mapAnsweredRequest(row: AnsweredRequestDbRow): AnsweredClubAccessRequest {
  const requester = oneOf(row.requester);
  const reviewer = oneOf(row.reviewer);
  return {
    id: row.id,
    requesterName:
      [requester?.first_name, requester?.last_name].filter(Boolean).join(' ') ||
      'Unknown requester',
    requesterEmail: requester?.email ?? 'No email on file',
    requestedClubName: row.requested_club_name,
    status: row.status === 'approved' ? 'approved' : 'denied',
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewerName:
      [reviewer?.first_name, reviewer?.last_name].filter(Boolean).join(' ') || 'Unknown reviewer',
    reviewNote: row.review_note?.trim() ? row.review_note : null,
  };
}

/**
 * MYK9-2530: requests a site admin has already answered (approved or denied), newest answer
 * first. Online-only, read on demand when the Answered view is opened.
 */
export async function getAnsweredClubAccessRequests(): Promise<AnsweredClubAccessRequest[]> {
  const { data, error } = await supabase
    .from('club_access_requests')
    .select(
      'id,requested_club_name,status,created_at,reviewed_at,review_note, requester:people!club_access_requests_requester_person_id_fkey(first_name,last_name,email), reviewer:people!club_access_requests_reviewed_by_fkey(first_name,last_name,email)'
    )
    .in('status', ['approved', 'denied'])
    .order('reviewed_at', { ascending: false, nullsFirst: false });

  if (error) throw error;
  return ((data ?? []) as unknown as AnsweredRequestDbRow[]).map(mapAnsweredRequest);
}

/**
 * MYK9-2528: the clubs whose access request was declined. A declined club that was not
 * deleted stays unauthorized, so Onboarding leaves it out of the waiting list by this set.
 */
export async function getDeclinedRequestClubIds(): Promise<string[]> {
  const { data, error } = await supabase
    .from('club_access_requests')
    .select('created_club_id')
    .eq('status', 'denied')
    .not('created_club_id', 'is', null);

  if (error) throw error;
  return (data ?? []).flatMap(row => (row.created_club_id ? [row.created_club_id] : []));
}

export interface ReviewClubAccessRequestInput {
  requestId: string;
  decision: 'approved' | 'denied';
  existingClubId?: string | null;
  clubName?: string | null;
  reviewNote?: string | null;
  /** MYK9-2513: with a decline, also delete the club the request created (refused while it has shows). */
  deleteClub?: boolean;
}

export async function reviewClubAccessRequest(
  input: ReviewClubAccessRequestInput
): Promise<string | null> {
  const { data, error } = await (supabase.rpc as CallableFunction)('review_club_access_request', {
    p_request_id: input.requestId,
    p_decision: input.decision,
    p_existing_club_id: input.existingClubId ?? null,
    p_club_name: input.clubName ?? null,
    p_review_note: input.reviewNote ?? null,
    // Sent only when asked for, so every other call is the one the server already knew.
    ...(input.deleteClub ? { p_delete_club: true } : {}),
  });

  if (error) throw error;
  return (data as string | null) ?? null;
}
