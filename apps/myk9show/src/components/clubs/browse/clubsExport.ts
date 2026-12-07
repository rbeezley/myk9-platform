import type { Club } from '@/types/club-types';

export function getClubLocation(club: Club): string {
  return [club.address?.city, club.address?.state].filter(Boolean).join(', ');
}

export const CLUB_EXPORT_HEADERS = ['Club', 'Location', 'Members', 'Upcoming Shows'];

/** The Clubs list as CSV rows, in `CLUB_EXPORT_HEADERS` order. */
export function clubExportRows(clubs: readonly Club[], clubShowCounts: Map<string, number>) {
  return clubs.map(club => [
    club.name,
    getClubLocation(club),
    club.memberIds?.length || 0,
    clubShowCounts.get(club.id) || 0,
  ]);
}
