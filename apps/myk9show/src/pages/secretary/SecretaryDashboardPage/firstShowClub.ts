import { useQueries } from '@tanstack/react-query';
import { withTimeout } from '@myk9/core';
import { supabase } from '@/lib/supabase';
import { PUBLISH_BLOCKERS_DEADLINE_MS } from '@/features/publishing/usePublishBlockers';
import { ScopeType, UserRole, type RoleScope } from '@/types/auth-types';
import { readPublishedClubs, rememberPublishedClub } from './publishedClubs';

// Not under the ['clubs'] prefix (MYK9-3243): the clubs replication invalidates that prefix on every
// download pass, and this online-only read would be sent again each time. A club that has not
// published needs a fresh answer per visit (staleTime 0 plus refetch on mount); one that has is
// remembered on the device and not asked again (MYK9-3339).
export const clubFirstShowStateQueryKey = (clubId: string) => ['first-show-state', clubId] as const;

interface FirstShowAnswer {
  publishedEver: boolean;
  draftShowId: string | null;
}

function parseFirstShowAnswer(data: unknown): FirstShowAnswer {
  const row = (data ?? {}) as { published_ever?: unknown; draft_show_id?: unknown };
  return {
    publishedEver: row.published_ever === true,
    draftShowId: typeof row.draft_show_id === 'string' ? row.draft_show_id : null,
  };
}

/** The clubs she runs (club admin or secretary), the one she just added first, then by id. */
export function firstShowCandidateClubIds(
  scopes: readonly Pick<RoleScope, 'scopeType' | 'scopeId' | 'roleId'>[] | undefined,
  preferClubId?: string | null
): string[] {
  const ids = [
    ...new Set(
      (scopes ?? [])
        .filter(
          s =>
            s.scopeType === ScopeType.CLUB &&
            (s.roleId === UserRole.CLUB_ADMIN || s.roleId === UserRole.SECRETARY)
        )
        .map(s => s.scopeId)
    ),
  ].sort();
  if (preferClubId && ids.includes(preferClubId)) {
    ids.splice(ids.indexOf(preferClubId), 1);
    ids.unshift(preferClubId);
  }
  return ids;
}

/**
 * The club whose first-show card the dashboard shows, or null. Reads ONLY club_first_show_state
 * (online-only; no local show list). A club whose first show was ever published is skipped
 * for good; a club still being checked holds the card back so it never flashes for an established
 * club; a club whose check is offline or failed shows no card (onboarding is not show-critical).
 */
export function useFirstShowClub(
  scopes: readonly Pick<RoleScope, 'scopeType' | 'scopeId' | 'roleId'>[] | undefined,
  preferClubId?: string | null
): { clubId: string; draftShowId: string | null } | null {
  const published = readPublishedClubs();
  const clubIds = firstShowCandidateClubIds(scopes, preferClubId).filter(id => !published.has(id));
  const queries = useQueries({
    queries: clubIds.map(clubId => ({
      queryKey: clubFirstShowStateQueryKey(clubId),
      queryFn: async () => {
        const { data, error } = await withTimeout(
          supabase.rpc('club_first_show_state', { p_club_id: clubId }),
          PUBLISH_BLOCKERS_DEADLINE_MS,
          'club_first_show_state'
        );
        if (error) throw error;
        const answer = parseFirstShowAnswer(data);
        if (answer.publishedEver) rememberPublishedClub(clubId);
        return answer;
      },
      networkMode: 'always' as const,
      retry: false,
      staleTime: 0,
    })),
  });

  for (const [index, clubId] of clubIds.entries()) {
    const query = queries[index]!;
    // A club that published stays done, even if a later refresh fails.
    if (query.data?.publishedEver) continue;
    // MYK9-2214: show the card only on an answer this visit's own check returned. React Query keeps
    // the last good answer through a refetch and a failed refetch; that stale answer is not shown.
    if (query.isSuccess && query.isFetchedAfterMount) {
      return { clubId, draftShowId: query.data.draftShowId };
    }
    // Offline or failed with no fresh answer: onboarding is not show-critical, so no card for this club.
    if (query.isFetching) return null; // still checking this club: show nothing yet
    continue;
  }
  return null;
}
