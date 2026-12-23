import { useMemo } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { canManageShowSurface } from '@/utils/roleScopes';
import type { Show } from '@/types/show-types';

/**
 * The shows a discovery surface may list (Find Shows, a club's page, search): no draft the viewer
 * does not manage. Since MYK9-3434 an entrant can READ a show they entered after it is hidden again,
 * so their own pages can name it; it must not come back as a show to find or enter.
 */
export function useDiscoverableShows<T extends Pick<Show, 'id' | 'clubId' | 'status'>>(
  shows: T[]
): T[] {
  const { userWithRoles, isSecretary, isAdmin, hasRole } = useAuthContext();
  return useMemo(() => {
    // Roles not resolved yet (a cold offline boot): keep the list, so a secretary's drafts do not
    // vanish while myK9Show cannot say who they are.
    if (!userWithRoles || !shows.some(show => show.status === 'draft')) return shows;
    return shows.filter(
      show =>
        show.status !== 'draft' ||
        canManageShowSurface({
          isSecretary,
          isAdmin,
          hasRole,
          userWithRoles,
          clubId: show.clubId ?? undefined,
        })
    );
  }, [shows, userWithRoles, isSecretary, isAdmin, hasRole]);
}
