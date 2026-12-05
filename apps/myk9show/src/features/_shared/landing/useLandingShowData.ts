import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Trial } from '@/components/trials/types/trial.types';
import { useEntriesByShowQuery } from '@/hooks/queries/useEntriesDatabase';
import { useAuthContext } from '@/hooks/useAuthContext';
import { isAccountSession } from '@/hooks/guestServerRead';
import { fetchShowClubOfficers } from '@/services/database/club-memberships/officers';
import { fetchShowCommittee } from '@/services/database/club-memberships/committee';
import { fetchShowConfirmedJudgeAssignments } from '@/services/database/_shared/judgeNamesByClass';
import { fetchPublicEntryCountsByShow } from '@/services/database/_shared/entryCounts';
import type { Show } from '@/types/show-types';
import { useShowOfficials } from '@/hooks/queries/useShowOfficials';
import { pickLateEntryContact } from './lateEntryContactContext';
import { useReplicatedClubName } from './useReplicatedClubName';
import { useEntryOpenBoundaryTick } from '@/hooks/useEntryOpenBoundaryTick';
import { useLandingEntryWindow } from './entryWindowContext';
import { buildLandingData, type LandingData, type LandingJudgesState } from './landingData';

export function useLandingShowData(
  show: Show | null | undefined,
  currentTrial: Trial | null | undefined,
  allTrials: Trial[]
): LandingData {
  const showId = show?.id ?? '';
  // The one window the owning page resolved (MYK9-2686), and a tick at each boundary so the
  // timeline's entry milestones are rebuilt from the clock, not frozen at the first render.
  const entryWindow = useLandingEntryWindow(show);
  const boundaryTick = useEntryOpenBoundaryTick(
    show?.entryOpenDate,
    show?.entryCloseDate,
    entryWindow.timeZone,
    { entryOpenTime: show?.entryOpenTime, entryCloseTime: show?.entryCloseTime }
  );
  const { user, loading: authLoading } = useAuthContext();
  const isAuthenticatedUser = isAccountSession(user);
  const entriesQuery = useEntriesByShowQuery(
    showId,
    !!showId && isAuthenticatedUser && !authLoading
  );
  const publicClassIds = useMemo(
    () =>
      (show?.trials ?? []).flatMap(trial => (trial.classes ?? []).map(classInfo => classInfo.id)),
    [show?.trials]
  );
  const publicCountsQuery = useQuery({
    queryKey: ['public-show-entry-counts', showId, publicClassIds.join(',')],
    queryFn: () =>
      fetchPublicEntryCountsByShow(showId, publicClassIds, 'select_landing_entry_counts'),
    enabled: !!showId && !authLoading && !isAuthenticatedUser && publicClassIds.length > 0,
    staleTime: 60_000,
  });
  // MYK9-985: judges come from get_show_judges (the one anon-callable judge-name path;
  // `people` is not readable by guests, so a judge_assignments -> people embed is empty for them).
  const judgesQuery = useQuery({
    queryKey: ['public-show-judges', showId],
    queryFn: async () => {
      const assignments = await fetchShowConfirmedJudgeAssignments(showId);
      // null = the read failed: throw so React Query retries instead of caching "no judges".
      if (assignments === null) throw new Error('get_show_judges failed');
      return assignments;
    },
    enabled: !!showId,
    staleTime: 60_000,
  });
  const judgeAssignments = judgesQuery.data;
  // Retained data from an earlier success stays `ready` even if a refetch fails.
  const judgesState: LandingJudgesState = judgeAssignments
    ? 'ready'
    : judgesQuery.isError
      ? 'error'
      : 'loading';
  const entryCount = useMemo(() => {
    if (authLoading) return null;
    if (isAuthenticatedUser) return entriesQuery.isError ? null : (entriesQuery.data?.length ?? 0);
    if (publicCountsQuery.isError || !publicCountsQuery.data) return null;
    return [...publicCountsQuery.data.values()].reduce((total, count) => total + count.total, 0);
  }, [
    authLoading,
    entriesQuery.data,
    entriesQuery.isError,
    publicCountsQuery.data,
    publicCountsQuery.isError,
    isAuthenticatedUser,
  ]);

  // A failed or pending officials read leaves the secretary unknown (undefined), never "none"; it never blocks the page.
  const officialsQuery = useShowOfficials(showId || undefined);
  const secretary = useMemo(
    () => (officialsQuery.isSuccess ? pickLateEntryContact(officialsQuery.data) : undefined),
    [officialsQuery.data, officialsQuery.isSuccess]
  );

  // MYK9-2045: the club's Officers list. A failed read prints none, never a blocked page.
  const officersQuery = useQuery({
    queryKey: ['public-show-club-officers', showId],
    queryFn: () => fetchShowClubOfficers(showId),
    enabled: !!showId,
    staleTime: 60_000,
  });
  const clubOfficers = officersQuery.data;

  // MYK9-2064: the Event Committee, the show's own list else the club's. Same failure rule.
  const committeeQuery = useQuery({
    queryKey: ['public-show-committee', showId],
    queryFn: () => fetchShowCommittee(showId),
    enabled: !!showId,
    staleTime: 60_000,
  });
  const committee = committeeQuery.data;

  // MYK9-2612: a show held without its club's name takes it from the clubs replica.
  const replicaClubName = useReplicatedClubName(
    show?.clubId,
    isAuthenticatedUser && !authLoading && !show?.clubName?.trim()
  );

  return useMemo(() => {
    // The club name goes in before the facts are built, so a show with no club name of its own
    // prints the replica's, and only then "the host club" (MYK9-2635).
    const showWithClub =
      show && !show.clubName?.trim() && replicaClubName
        ? { ...show, clubName: replicaClubName }
        : show;
    return buildLandingData(
      showWithClub,
      currentTrial,
      allTrials,
      entryCount,
      judgeAssignments,
      judgesState,
      secretary,
      clubOfficers,
      committee,
      entryWindow
    );
  }, [
    replicaClubName,
    show,
    currentTrial,
    allTrials,
    entryCount,
    judgeAssignments,
    judgesState,
    secretary,
    clubOfficers,
    committee,
    entryWindow,
    boundaryTick,
  ]);
}
