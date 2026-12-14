import { useEffect } from 'react';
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
