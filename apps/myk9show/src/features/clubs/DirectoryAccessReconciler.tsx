import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { shouldLoadPeopleDirectory } from '@/services/database/users/peopleDirectoryAccess';
import { deviceDirectoryAccess, useDirectoryAccess } from './directoryWaitsForApproval';
import {
  applyDirectoryAccessChange,
  applyDirectoryClosed,
  planDirectoryAccessChange,
  readLastDirectoryAccess,
  replicaPredatesSession,
  writeLastDirectoryAccess,
  type DirectoryPruners,
  type DirectoryRefreshers,
} from './directoryAccessReconcile';

/** Cached searches and owner lookups that hold directory rows. */
const DIRECTORY_QUERY_KEYS = ['dogs', 'users', 'person', 'person-picker', 'registration-dogs'];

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

async function loadPruners(keepsPeopleDirectory: boolean): Promise<DirectoryPruners> {
  const [{ replicatedDogsTable }, { replicatedDogRegistrationsTable }, { useUserStore }] =
    await Promise.all([
      import('@/services/replication/ReplicatedDogsTable'),
      import('@/services/replication/ReplicatedDogRegistrationsTable'),
      import('@/store/userStore'),
    ]);
  const { reloadPeople } = await loadRefreshers();
  return {
    serverStillAllows: async () => {
      const { data, error } = await supabase.rpc('can_read_dog_directory');
      if (error) throw error;
      return data === true;
    },
    pruneDogs: async () => (await replicatedDogsTable.reconcileDeleted()) !== null,
    pruneRegistrations: async () => {
      const pass = await replicatedDogRegistrationsTable.reconcileWithServerIds();
      await replicatedDogRegistrationsTable.removeResolvedPlaceholders();
      return pass !== null;
    },
    // Staff whose approval was revoked still load people (now only their own);
    // anyone else keeps no directory at all (SA-008).
    prunePeople: async () => {
      if (keepsPeopleDirectory) return reloadPeople();
      useUserStore.getState().setUsers([]);
      return true;
    },
  };
}

/**
 * MYK9-3411: keeps this device's saved people and dogs in line with whether this
 * account may read the shared directory: the club gets approved, or (MYK9-3418) an
 * exhibitor becomes staff, and (MYK9-3414) removes them when that access ends
 * (see directoryAccessReconcile.ts). Renders nothing; mount once inside AuthProvider and the query client.
 */
export function DirectoryAccessReconciler(): null {
  const { userWithRoles } = useAuthContext();
  const { userId, canRead: staffAnswer } = useDirectoryAccess();
  const canRead = deviceDirectoryAccess(userWithRoles?.roles, staffAnswer);
  const keepsPeopleDirectory = shouldLoadPeopleDirectory(userWithRoles?.roles);
  const queryClient = useQueryClient();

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
      if (change === 'closed') {
        const pruners = await loadPruners(keepsPeopleDirectory);
        if (cancelled) return;
        const outcome = await applyDirectoryClosed(pruners, () =>
          writeLastDirectoryAccess(userId, 'closing')
        );
        if (outcome === 'still-open') return;
        await Promise.all(
          DIRECTORY_QUERY_KEYS.map(key => queryClient.resetQueries({ queryKey: [key] }))
        );
        if (!cancelled && outcome === 'done') writeLastDirectoryAccess(userId, false);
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
  }, [userId, canRead, keepsPeopleDirectory, queryClient]);

  return null;
}
