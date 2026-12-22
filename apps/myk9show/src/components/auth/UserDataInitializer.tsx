import React from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { logger } from '@/services/LoggingService';
import {
  shouldLoadPeopleDirectory,
  keepPeopleDirectoryPurged,
  areRolesResolved,
} from '@/services/database/users/peopleDirectoryAccess';

// Loads users whenever the authenticated user changes (e.g. after login).
// Must render inside AuthProvider.
export function UserDataInitializer() {
  const { user, userWithRoles, rbacLoading } = useAuthContext();
  // SA-008: only management surfaces consume the people directory. Gate the
  // bulk fetch so a plain-exhibitor session never loads it. Re-runs if roles
  // resolve after `user` (RBAC loads async).
  const shouldLoad = shouldLoadPeopleDirectory(userWithRoles?.roles);
  // Roles are only truly resolved when RBAC finished AND userWithRoles is set —
  // `!rbacLoading` alone is true during the initial auth window (see helper).
  const rolesResolved = areRolesResolved({ rbacLoading, hasUserWithRoles: !!userWithRoles });

  React.useEffect(() => {
    if (!user) return;

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const run = async () => {
      const { useUserStore } = await import('@/store/userStore');
      if (cancelled) return;

      if (shouldLoad) {
        try {
          // This app-wide preload supports names and owner pickers on every
          // management route. Role labels are loaded by the role-aware surfaces
          // themselves; skipping them here keeps code-before-migration previews
          // from requesting an RPC that has not been deployed yet.
          await useUserStore.getState().loadUsers({ includeRoleLabels: false });
        } catch (error) {
          logger.error('Failed to load user data after auth:', 'app', {}, error as Error);
        }
        return;
      }

      // SA-008: non-management session. Wait until roles ACTUALLY resolve (not
      // just !rbacLoading — that is true too early), then keep any people
      // directory a prior management session persisted in this browser
      // (myk9show-user-storage, async IndexedDB) purged — now and on rehydration.
      if (!rolesResolved) return;

      const stop = keepPeopleDirectoryPurged(
        {
          getPeopleCount: () => useUserStore.getState().people.length,
          clearPeople: () => {
            useUserStore.getState().setUsers([]);
            // MYK9-3350: a saved directory here means access ended on this
            // device, so strip sent show-desk rows now, not at the next start.
            void import('@/services/database/users/signOutPeopleRedaction')
              .then(m => m.redactShowDeskRows())
              .catch(error =>
                logger.error('Could not remove show-desk contacts', 'app', {}, error as Error)
              );
          },
          subscribe: listener => useUserStore.subscribe(listener),
        },
        { rolesResolved: true, canLoadDirectory: false }
      );
      if (cancelled) stop();
      else unsubscribe = stop;
    };

    run();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [user, shouldLoad, rolesResolved]);

  return null;
}
