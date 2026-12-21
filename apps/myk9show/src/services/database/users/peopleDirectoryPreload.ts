import { useUserStore } from '@/store/userStore';
import { mustStripContacts } from '@/store/userStoreContactRedaction';
import { isDirectoryCurrent } from '@/store/userStoreDirectoryStamp';

/**
 * MYK9-3339: the app-start load of the people directory. A copy this account downloaded in full a
 * few minutes ago, under the same roles, is reused, so a reload does not page the whole table
 * again. Screens that change people, or open a picker, still call `loadUsers` themselves.
 */
export async function preloadPeopleDirectory(
  viewerId: string,
  roles: readonly string[]
): Promise<void> {
  // The saved copy is read from IndexedDB after the store is created.
  if (!useUserStore.persist.hasHydrated()) await useUserStore.persist.rehydrate();

  const { directoryStamp, directoryAccess, users, directoryIncomplete, loadUsers, setAccess } =
    useUserStore.getState();
  const access = [...new Set(roles)].sort();
  const before = directoryAccess?.split(',') ?? access;
  const sameAccess = before.join(',') === access.join(',');
  // What a removed role could read must not outlive it, even if the download below fails.
  setAccess(
    access.join(','),
    before.some(role => !access.includes(role))
  );

  // An offline start reuses nothing: the failed download marks the copy, so the next start
  // downloads what changed on the server meanwhile.
  const current =
    sameAccess &&
    navigator.onLine &&
    isDirectoryCurrent({
      stamp: directoryStamp,
      viewerId,
      count: users.length,
      incomplete: directoryIncomplete,
      contactsStripped: mustStripContacts(),
    });
  if (current) return;

  // Role labels are loaded by the role-aware surfaces themselves; skipping them here keeps
  // code-before-migration previews from requesting an RPC that has not been deployed yet.
  await loadUsers({ includeRoleLabels: false });
}
