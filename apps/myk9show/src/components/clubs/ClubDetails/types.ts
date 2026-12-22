import { Club } from '@/types/club-types';

export interface ClubDetailsProps {
  selectedClub: Club | null;
}

export type ClubTab = 'shows' | 'about' | 'members' | 'payments';

export interface ShowStatus {
  status: 'completed' | 'registration' | 'upcoming' | 'cancelled';
  label: string;
}

/** Shape of an individual show from the Club model */
export type ClubShow = Club['upcomingShows'][number];
