import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchClubFollowAdminState,
  fetchClubFollowState,
  fetchMyFollowedClubs,
  followClub,
  setClubFollowEnabled,
  unfollowClub,
} from './clubFollowApi';

/** Every club-follow query starts with this, so one call refreshes them all. */
export const CLUB_FOLLOW_QUERY_ROOT = ['club-follow'] as const;

const keys = {
  state: (clubId: string) => ['club-follow', 'state', clubId] as const,
  mine: ['club-follow', 'mine'] as const,
  admin: (clubId: string) => ['club-follow', 'admin', clubId] as const,
};

/** Whether this club takes followers and whether the signed-in account follows it. */
export function useClubFollowState(clubId: string, signedIn: boolean) {
  return useQuery({
    queryKey: keys.state(clubId),
    queryFn: () => fetchClubFollowState(clubId),
    enabled: signedIn && Boolean(clubId),
    staleTime: 60_000,
  });
}

export function useToggleClubFollow(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (follow: boolean) => (follow ? followClub(clubId) : unfollowClub(clubId)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.state(clubId) });
      void queryClient.invalidateQueries({ queryKey: keys.mine });
      void queryClient.invalidateQueries({ queryKey: keys.admin(clubId) });
    },
  });
}

export function useMyFollowedClubs(signedIn: boolean) {
  return useQuery({
    queryKey: keys.mine,
    queryFn: fetchMyFollowedClubs,
    enabled: signedIn,
    staleTime: 60_000,
  });
}

export function useUnfollowFromList() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (clubId: string) => unfollowClub(clubId),
    onSuccess: (_data, clubId) => {
      void queryClient.invalidateQueries({ queryKey: keys.mine });
      void queryClient.invalidateQueries({ queryKey: keys.state(clubId) });
      void queryClient.invalidateQueries({ queryKey: keys.admin(clubId) });
    },
  });
}

export function useClubFollowAdminState(clubId: string, signedIn = true) {
  return useQuery({
    queryKey: keys.admin(clubId),
    queryFn: () => fetchClubFollowAdminState(clubId),
    enabled: signedIn && Boolean(clubId),
    retry: false,
  });
}

export function useSetClubFollowEnabled(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => setClubFollowEnabled(clubId, enabled),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.admin(clubId) });
      void queryClient.invalidateQueries({ queryKey: keys.state(clubId) });
    },
  });
}
