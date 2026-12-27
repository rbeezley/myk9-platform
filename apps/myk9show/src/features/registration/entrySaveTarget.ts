/**
 * MYK9-3666: where a staff entry is saved. There is one Add entry, so the secretary never picks:
 * the server takes it when it can be reached, this device keeps it (and uploads it later) when
 * it cannot. The screen reads the hook; the save asks again, because the internet can go in between.
 */
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { isServerReachableNow, subscribeServerReachability } from '@/lib/serverReachability';
import { replicatedDogRegistrationsTable, replicatedDogsTable } from '@/services/replication';

/** `onlineManager` starts online on a cold offline boot, so the browser's own flag counts too. */
export function serverOutOfReach(): boolean {
  return (
    !onlineManager.isOnline() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    !isServerReachableNow()
  );
}

function subscribe(listener: () => void): () => void {
  const unsubscribeOnline = onlineManager.subscribe(listener);
  const unsubscribeReachable = subscribeServerReachability(listener);
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    unsubscribeOnline();
    unsubscribeReachable();
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** Whether a staff entry on screen would be saved on this device now. Never for an exhibitor. */
export function useSavesEntryOnDevice(staffWorkflow: boolean): boolean {
  const outOfReach = useSyncExternalStore(subscribe, serverOutOfReach, () => false);
  return staffWorkflow && outOfReach;
}

/**
 * Whether a dog added or edited here has not reached the server yet. The server would refuse its
 * entry; the device path makes the entry wait for the dog.
 */
export async function hasUnsentDog(dogIds: readonly string[]): Promise<boolean> {
  const pending = await Promise.all(
    [...new Set(dogIds)].flatMap(dogId => [
      replicatedDogsTable.getPendingMutationIdsForRow(dogId),
      replicatedDogRegistrationsTable.getPendingMutationIdsForDog(dogId),
    ])
  );
  return pending.some(ids => ids.length > 0);
}

const UNSENT_DOG_CHECK_MS = 3_000;

/**
 * Whether a staff entry may be kept on this device although the server can be reached, because one
 * of its dogs is still being sent. Asked again and again: the dog gets sent, or is edited here (a registration added).
 */
export function useHasUnsentDog(dogIds: readonly string[], enabled: boolean): boolean {
  const { data } = useQuery({
    queryKey: ['unsent-dog', dogIds],
    queryFn: () => hasUnsentDog(dogIds),
    enabled: enabled && dogIds.length > 0,
    networkMode: 'always',
    retry: false,
    staleTime: 0,
    refetchInterval: UNSENT_DOG_CHECK_MS,
  });
  return enabled && data === true;
}
