import { useEffect, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import {
  GUEST_READ_QUERY_OPTIONS,
  resolveGuestRead,
  useQueryOnlineStatus,
} from '@/hooks/guestServerRead';
import { useClubStore } from '@/store/clubStore';
import { getPublicDirectoryClubs } from '@/services/database/clubs';
import { useShowStore } from '@/store/showStore';
import type { Club } from '@/types/club-types';
import { filterVisibleBrowseClubs } from './browseClubsVisibility';

export interface ClubFilters {
  search: string;
}

const INITIAL_FILTERS: ClubFilters = {
  search: '',
};

export interface BrowseClubsData {
  clubs: Club[];
  filteredClubs: Club[];
  isLoading: boolean;
  hasError: boolean;
  /**
   * A signed-out visitor with no connection. The guest directory is
   * online-only (MYK9-747), so this is its own state, never an empty list.
   */
  isOffline: boolean;
  handleRetry: () => void;
  filters: ClubFilters;
  setFilters: React.Dispatch<React.SetStateAction<ClubFilters>>;
  hasActiveFilters: boolean;
  clearAllFilters: () => void;
  /** Map of clubId → upcoming show count */
  clubShowCounts: Map<string, number>;
}

const NO_CLUBS: Club[] = [];

/** Query key for the signed-out directory, per principal (sign-out changes it). */
export const PUBLIC_CLUB_DIRECTORY_QUERY_KEY = ['clubs', 'public-directory'] as const;

export function useBrowseClubsData(): BrowseClubsData {
  const { userWithRoles } = useAuthContext();
  const { isGuest, isSignedIn, authLoading, principalKey } = useDirectoryViewer();
  // Only a signed-in viewer reads the replica (see the INTENT below).
  const storedClubs = useClubStore(state => (isSignedIn ? state.clubs : NO_CLUBS));
  const readiness = useClubStore(state => state.clubReadiness);
  // MYK9-2168: the replica is device-wide, so right after a reload it can still hold
  // what the previous account could see (a pending club the server hides from this
  // viewer). Rows count only once this account's sync settled ('fresh'), or when
  // offline, where the saved list is all there is (club names only; the next
  // authenticated sync prunes it). Bounded exposure, accepted: a failed sync
  // ('unavailable') or offline keeps showing the saved list, club names only; an
  // unauthorized club cannot publish. Only 'loading' (nothing settled yet) hides it.
  const replicaClubs = readiness === 'loading' ? NO_CLUBS : storedClubs;
  const ensureClubsReady = useClubStore(state => state.ensureClubsReady);
  const shows = useShowStore(state => state.shows);

  // INTENT: the guest club directory is ONLINE-ONLY by owner decision
  // (MYK9-747). The clubs replica is shared across sign-in states on one
  // device, so a cached row can leak a revoked or never-authorized club to a
  // signed-out visitor. Guests therefore read clubs_select straight from the
  // server and never touch the replica, not even as an offline fallback. The
  // guest directory is not a show-day surface, so offline-first does not
  // apply; offline, it says so instead of listing clubs. A cached query
  // result is never authoritative either (see guestServerRead.ts).
  const guestQuery = useQuery({
    queryKey: [...PUBLIC_CLUB_DIRECTORY_QUERY_KEY, principalKey],
    queryFn: getPublicDirectoryClubs,
    enabled: isGuest,
    ...GUEST_READ_QUERY_OPTIONS,
  });
  const isOnline = useQueryOnlineStatus();
  const guestRead = resolveGuestRead(guestQuery, isOnline);

  // Until auth resolves the viewer is unknown, so both sources stay empty.
  // A guest sees only a result fetched since this mount (resolveGuestRead).
  const clubs = isGuest ? (guestRead.kind === 'ready' ? guestRead.data : NO_CLUBS) : replicaClubs;
  const visibleClubs = useMemo(
    () => filterVisibleBrowseClubs(clubs, userWithRoles?.roles),
    [clubs, userWithRoles?.roles]
  );

  // Neither a pending, offline nor failed guest read may render as "no clubs".
  const isOffline = isGuest && guestRead.kind === 'offline';
  const isLoading = authLoading
    ? true
    : isGuest
      ? guestRead.kind === 'loading'
      : readiness === 'loading';
  const hasError = isGuest
    ? guestRead.kind === 'error'
    : isSignedIn && readiness === 'unavailable' && replicaClubs.length === 0;
  const refetchGuest = guestQuery.refetch;
  const handleRetry = useCallback(() => {
    if (isGuest) {
      void refetchGuest();
      return;
    }
    void ensureClubsReady({ force: true });
  }, [isGuest, refetchGuest, ensureClubsReady]);

  // URL-backed so a refresh, back-navigation, or shared link keeps the same
  // result set (MYK9-221). Same [values, setValues] contract as useState.
  const [filters, setFilters] = useUrlFilters<ClubFilters>(INITIAL_FILTERS);

  // Signed-in browse uses the narrow club-only readiness path over the
  // replica. Guests never reach it (see the INTENT above).
  useEffect(() => {
    if (isSignedIn) void ensureClubsReady();
  }, [ensureClubsReady, isSignedIn]);

  // Compute upcoming show counts per club
  const clubShowCounts = useMemo(() => {
    const now = new Date();
    const counts = new Map<string, number>();
    for (const show of shows) {
      if (new Date(show.endDate) >= now && show.clubId) {
        counts.set(show.clubId, (counts.get(show.clubId) || 0) + 1);
      }
    }
    return counts;
  }, [shows]);

  // Filter clubs by search text
  const filteredClubs = useMemo(() => {
    let result = visibleClubs;

    // Search filter: match name, city, or state
    if (filters.search.trim()) {
      const query = filters.search.toLowerCase().trim();
      result = result.filter(
        club =>
          club.name.toLowerCase().includes(query) ||
          club.address?.city?.toLowerCase().includes(query) ||
          club.address?.state?.toLowerCase().includes(query)
      );
    }

    // Sort alphabetically by name
    return [...result].sort((a, b) => a.name.localeCompare(b.name));
  }, [visibleClubs, filters]);

  const hasActiveFilters = filters.search.trim() !== '';

  const clearAllFilters = useCallback(() => {
    setFilters(INITIAL_FILTERS);
  }, [setFilters]);

  return {
    clubs: visibleClubs,
    filteredClubs,
    isLoading,
    hasError,
    isOffline,
    handleRetry,
    filters,
    setFilters,
    hasActiveFilters,
    clearAllFilters,
    clubShowCounts,
  };
}
