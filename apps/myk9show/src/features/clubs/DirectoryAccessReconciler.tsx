import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { deviceDirectoryAccess, useDirectoryAccess } from './directoryWaitsForApproval';
import { useReloadWhenDirectoryCloses } from './useReloadWhenDirectoryCloses';
import {
  applyDirectoryAccessChange,
  planDirectoryAccessChange,
  readLastDirectoryAccess,
  replicaPredatesSession,
  writeLastDirectoryAccess,
  type DirectoryRefreshers,
} from './directoryAccessReconcile';

/** When this app session started; a dog replica fully synced before it may be stale. */
const SESSION_STARTED_AT = Date.now();

async function dogReplicaPredatesSession(): Promise<boolean> {
  try {
    const { replicatedDogsTable } = await import('@/services/replication/ReplicatedDogsTable');
    const metadata = await replicatedDogsTable.getSyncMetadataOrThrow('');
    return replicaPredatesSession(metadata?.lastFullSyncAt, SESSION_STARTED_AT);
  } catch {
    // Unreadable metadata: refresh, which is safe and only costs one full pull.
    return true;
  }
}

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
 * MYK9-3411: keeps this device's saved people and dogs in line with whether this
 * account may read the shared directory: the club gets approved, or (MYK9-3418) an
 * exhibitor becomes staff (see directoryAccessReconcile.ts), and (MYK9-3414) reloads
 * the app when that access ends. Renders nothing; mount once inside AuthProvider and the query client.
 */
export function DirectoryAccessReconciler(): null {
  const { userWithRoles } = useAuthContext();
  const { userId, canRead: staffAnswer } = useDirectoryAccess();
  const canRead = deviceDirectoryAccess(userWithRoles?.roles, staffAnswer);
  const queryClient = useQueryClient();
  useReloadWhenDirectoryCloses(userId, canRead);

  useEffect(() => {
    if (!userId || canRead === undefined) return;
    const previous = readLastDirectoryAccess(userId);
    let cancelled = false;
    const run = async () => {
      const predates = canRead && previous === null ? await dogReplicaPredatesSession() : false;
      if (cancelled) return;
      const change = planDirectoryAccessChange(previous, canRead, predates);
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
