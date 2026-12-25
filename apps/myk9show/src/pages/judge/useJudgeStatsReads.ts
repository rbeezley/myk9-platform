import { useAuthContext } from '@/hooks/useAuthContext';
import {
  useMyJudgeStats,
  useUpcomingJudgeAssignments,
  useJudgeQualificationSummary,
} from '@/hooks/queries/useJudgeAnalyticsQuery';
import {
  getQualificationsReadState,
  type QualificationsReadState,
} from '@/features/judges/qualificationsReadState';
import { useOnlineStatus } from '@/lib/networkUtils';

/**
 * The three My Stats reads, each with what we actually know about it (MYK9-3523).
 * A zero or an empty-state line is only true in `ready` or `stale`.
 */
export function useJudgeStatsReads() {
  // Analytics tables key assignments by the database person ID, not the
  // Supabase auth UUID. Using user.id made an assigned judge see empty stats.
  // `personId` is also cached on the device, so it survives a cold offline start.
  const { personId, personIdentityState, personIdentityLookup } = useAuthContext();
  const isOnline = useOnlineStatus();
  const id = personId ?? undefined;

  const stats = useMyJudgeStats(id);
  const upcoming = useUpcomingJudgeAssignments(id);
  const qualifications = useJudgeQualificationSummary(id);

  // With no id the reads are switched off. That is still "loading" while the
  // lookup can answer, and unavailable once it cannot.
  const identityUnavailable =
    !id &&
    !personIdentityLookup?.fetching &&
    (personIdentityState === 'missing' || personIdentityLookup?.failed === true || !isOnline);

  const stateOf = (query: {
    data: unknown;
    isError: boolean;
    fetchStatus: 'fetching' | 'paused' | 'idle';
  }): QualificationsReadState =>
    identityUnavailable
      ? 'unavailable'
      : getQualificationsReadState({
          hasList: query.data !== undefined,
          isError: query.isError,
          fetchStatus: query.fetchStatus,
        });

  const reads = [stats, upcoming, qualifications];
  const states = reads.map(stateOf);

  const retry = () => {
    if (identityUnavailable) {
      personIdentityLookup?.retry();
      return;
    }
    reads.forEach((query, i) => {
      if (states[i] === 'unavailable' || states[i] === 'stale') void query.refetch();
    });
  };

  return {
    stats: stats.data,
    statsState: stateOf(stats),
    upcoming: upcoming.data,
    upcomingState: stateOf(upcoming),
    qualSummary: qualifications.data,
    qualState: stateOf(qualifications),
    hasUnavailable: states.includes('unavailable'),
    hasStale: states.includes('stale'),
    retry,
  };
}
