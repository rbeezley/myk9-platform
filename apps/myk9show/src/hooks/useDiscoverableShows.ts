import { useCallback, useMemo } from 'react';
import { useAccountEnteredShowIds } from '@/hooks/queries/useAccountEnteredShowIds';
import { useMyMemberClubIds } from '@/hooks/queries/useMyMemberClubIds';
import { usePracticeClubIds } from '@/hooks/queries/usePracticeClubIds';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { canManageShowSurface } from '@/utils/roleScopes';
import type { Show } from '@/types/show-types';

/**
 * The shows a discovery surface may list (Find Shows, a club's page, search): no draft the viewer
 * does not manage, and no practice show (MYK9-3675) from outside its club. Since MYK9-3434 an
 * entrant can READ a show they entered after it is hidden again, so their own pages can name it;
 * a hidden draft must not come back as a show to find or enter.
 *
 * A listing rule only: a direct link still opens a practice show and takes an entry.
 */
export function useDiscoverableShows<
  T extends Pick<Show, 'id' | 'clubId' | 'status' | 'isPractice'>,
>(shows: T[]): T[] {
  const { userWithRoles, isSecretary, isAdmin, hasRole } = useAuthContext();
  const personId = useEntriesPersonId();
  // A saved show whose club row has not arrived cannot say whether it is a practice one.
  const unknown = !isAdmin && shows.some(show => show.clubId && show.isPractice === undefined);
  const { ids: practiceClubIds, isLoading: askingClubs } = usePracticeClubIds(unknown);
  const isPractice = useCallback(
    (show: T) => show.isPractice ?? practiceClubIds.includes(show.clubId ?? ''),
    [practiceClubIds]
  );
  // Membership and entries are read only when there is a practice show to decide about.
  const practicePersonId = !isAdmin && shows.some(isPractice) ? personId : null;
  const memberClubIds = useMyMemberClubIds(practicePersonId);
  const enteredShowIds = useAccountEnteredShowIds(practicePersonId).all;

  return useMemo(() => {
    // Held back until known, so a practice show never flashes into a list.
    const isUnknown = (show: T) => askingClubs && !!show.clubId && show.isPractice === undefined;
    if (!shows.some(show => show.status === 'draft' || isPractice(show) || isUnknown(show)))
      return shows;
    const belongsTo = (show: T) =>
      isAdmin ||
      enteredShowIds.includes(show.id) ||
      memberClubIds.includes(show.clubId ?? '') ||
      (userWithRoles?.scopes ?? []).some(
        scope =>
          scope.scopeId === show.id ||
          (!!show.clubId && [scope.scopeId, scope.clubId].includes(show.clubId))
      );
    // A draft is listed only for a viewer known to manage it: unresolved roles list none.
    return shows.filter(
      show =>
        ((!isPractice(show) && !isUnknown(show)) || belongsTo(show)) &&
        (show.status !== 'draft' ||
          canManageShowSurface({
            isSecretary,
            isAdmin,
            hasRole,
            userWithRoles,
            clubId: show.clubId ?? undefined,
          }))
    );
  }, [
    shows,
    userWithRoles,
    isSecretary,
    isAdmin,
    hasRole,
    memberClubIds,
    enteredShowIds,
    isPractice,
    askingClubs,
  ]);
}
