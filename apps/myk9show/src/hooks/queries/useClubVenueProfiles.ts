import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createClubVenueProfile,
  deleteClubVenueProfile,
  getClubVenueProfiles,
  updateClubVenueProfile,
} from '@/services/database/venue-profiles';
import type { ClubVenueProfile } from '../../types/premium-types';

const key = (clubId: string) => ['club_venue_profiles', clubId] as const;

export function useClubVenueProfiles(clubId: string) {
  return useQuery({
    queryKey: key(clubId),
    queryFn: () => getClubVenueProfiles(clubId),
    enabled: !!clubId,
    // MYK9-3484: venues are edited from a second tab; the show's card must not stay stale.
    refetchOnWindowFocus: 'always',
  });
}

export function useCreateVenueProfile(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<ClubVenueProfile, 'id' | 'createdAt' | 'updatedAt'>) =>
      createClubVenueProfile(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(clubId) }),
  });
}

export function useUpdateVenueProfile(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      updates,
    }: {
      id: string;
      updates: Partial<Omit<ClubVenueProfile, 'id' | 'clubId' | 'createdAt' | 'updatedAt'>>;
    }) => updateClubVenueProfile(id, updates),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(clubId) }),
  });
}

export function useDeleteVenueProfile(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteClubVenueProfile(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(clubId) }),
  });
}
