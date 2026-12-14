import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ATTENDED_SHOW_LOADED_EVENT } from '@/services/replication/pastShowLoader';
import { useAuthContext } from '@/hooks/useAuthContext';
import { setSyncAccount } from '@/services/replication/attendedShowsFilter';

/**
 * Tells the replication layer who is signed in and which roles they hold, so an exhibitor-only
 * device can leave out shows it does not attend (MYK9-3018). The provider sits above the auth
 * context, so the replication code reads this registration instead. No roles yet (a cold offline
 * boot) registers an account the filter treats as unresolved: nothing is left out.
 */
export function useSyncAccountRegistration(): void {
  const { user, getUserRoles } = useAuthContext();
  const authUserId = user?.id;
  const roleKey = [...getUserRoles()].sort().join(',');
  useEffect(() => {
    setSyncAccount(
      authUserId
        ? {
            authUserId,
            roles: roleKey ? (roleKey.split(',') as ReturnType<typeof getUserRoles>) : [],
          }
        : null
    );
    return () => setSyncAccount(null);
  }, [authUserId, roleKey]);
}

/**
 * A show's armbands landed in the background (opened show or My Entries backfill): everything
 * that shows an armband number reads them again, so none stays blank until another refresh.
 */
export function useRefreshOnAttendedShowLoaded(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      // Every screen that shows an armband number reads it through a different query family;
      // refetching just the active queries is cheap and cannot miss one.
      void queryClient.invalidateQueries();
    };
    window.addEventListener(ATTENDED_SHOW_LOADED_EVENT, refresh);
    return () => window.removeEventListener(ATTENDED_SHOW_LOADED_EVENT, refresh);
  }, [queryClient]);
}
