import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useDirectoryAccess } from './directoryWaitsForApproval';
import {
  applyDirectoryAccessChange,
  planDirectoryAccessChange,
  readLastDirectoryAccess,
  writeLastDirectoryAccess,
  type DirectoryRefreshers,
} from './directoryAccessReconcile';

async function loadRefreshers(): Promise<DirectoryRefreshers> {
  const [{ replicatedDogsTable }, { replicatedDogRegistrationsTable }, { useUserStore }] =
    await Promise.all([
      import('@/services/replication/ReplicatedDogsTable'),
      import('@/services/replication/ReplicatedDogRegistrationsTable'),
      import('@/store/userStore'),
    ]);
  return {
    fullDogSync: () => replicatedDogsTable.sync('', { forceFullSync: true }),
    fullRegistrationSync: () =>
      replicatedDogRegistrationsTable.sync(undefined, { forceFullSync: true }),
    // loadUsers records a failure or a short load in the store instead of throwing.
    reloadPeople: async () => {
      await useUserStore.getState().loadUsers({ includeRoleLabels: false });
      const { error, directoryIncomplete } = useUserStore.getState();
      return !error && !directoryIncomplete;
    },
  };
}

/**
 * MYK9-3411: keeps this device's saved people and dogs in line with the server's
 * answer to "may this staff member read the shared directory?" once the club is
 * approved (see directoryAccessReconcile.ts). Renders nothing; mount once inside AuthProvider and the query client.
 */
export function DirectoryAccessReconciler(): null {
  const { userId, canRead } = useDirectoryAccess();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId || canRead === undefined) return;
    const change = planDirectoryAccessChange(readLastDirectoryAccess(userId), canRead);
    let cancelled = false;
    const run = async () => {
      if (change === 'none') {
        writeLastDirectoryAccess(userId, canRead);
        return;
      }
      const ok = await applyDirectoryAccessChange(change, await loadRefreshers());
      if (cancelled) return;
      // Show whatever did arrive, even when part of the refresh failed; the answer is
      // recorded only once everything succeeded, so the rest is tried again next time.
      await queryClient.invalidateQueries({ queryKey: ['dogs'] });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      if (ok) writeLastDirectoryAccess(userId, canRead);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [userId, canRead, queryClient]);

  return null;
}
