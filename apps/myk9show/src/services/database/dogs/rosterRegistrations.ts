/**
 * Registrations for the online dog roster, from the device copy when it can be trusted (MYK9-3257).
 *
 * The roster's dogs and owners come from the server, but every refetch also asked the server for
 * the dogs' registrations, including the refetches `useRegistrationsReplicaCacheSync` runs because
 * the registrations replica just changed. That read is `dog_id = ANY(...)` on a table the device
 * already downloaded. So the roster answers from the replica when the replica is known current, and
 * asks the server for the dogs the replica has no registration for (a new dog's rows may not have
 * arrived yet), which is also the answer for a cold device.
 *
 * "Known current" is two records: the stored one (a full sync finished, the last pass did not fail,
 * the cached row count reached a server count) and this page load's last error-free pass by the
 * signed-in account, within `ROSTER_REPLICA_MAX_AGE_MS`. A fresh page load asks the server until
 * its first pass finishes.
 * The registrations table keeps no per-account stamp, but only the dogs the server roster returned
 * are asked for, so another account's rows are never shown, and a dog with unsent work on this device
 * goes to the server (a server read has no queue overlay). Printed sheets, dog detail and reports
 * keep `loadDogRegistrations` (server first): they need a read that says it was complete.
 */
import type { SyncMetadata } from '@myk9/replication';
import { features } from '@/config/features';
import { replicatedDogRegistrationsTable } from '@/services/replication/ReplicatedDogRegistrationsTable';

/** A sync pass runs every 1 to 5 minutes while the device is online; older than this, ask the server. */
export const ROSTER_REPLICA_MAX_AGE_MS = 10 * 60 * 1000;

/** What a roster registrations read returns: the shape of the server read it replaces. */
export interface RosterRegistrationsRead {
  data: Record<string, unknown>[] | null;
  error: unknown;
  answered: number;
  unreachableDogIds: string[];
}

type ReplicaSyncRecord = Pick<
  SyncMetadata,
  'lastFullSyncAt' | 'syncStatus' | 'totalRows' | 'expectedRemoteRows'
>;

/**
 * True when the registrations replica is whole as of its last counted sync: a full sync finished,
 * the last pass did not fail, and the rows cached reached the count the server gave. A sync that
 * recorded no server count was never checked, so it is not trusted.
 * `lastIncrementalSyncAt` is not used: it is the newest row's server `updated_at`, which a quiet
 * table never advances, so it says nothing about when the device last checked.
 */
export function replicaIsWhole(metadata: ReplicaSyncRecord | null | undefined): boolean {
  if (!metadata || !(metadata.lastFullSyncAt > 0)) return false;
  if (metadata.syncStatus === 'error') return false;
  if (metadata.expectedRemoteRows === undefined) return false;
  return (metadata.totalRows ?? 0) >= metadata.expectedRemoteRows;
}

/** True when a pass this page load, by the signed-in account, finished error-free within the window. */
export function checkedRecently(lastCompletedSyncAt: number | null, now: number): boolean {
  return lastCompletedSyncAt !== null && now - lastCompletedSyncAt <= ROSTER_REPLICA_MAX_AGE_MS;
}

export async function readRosterRegistrations(
  dogIds: string[],
  readServer: (dogIds: string[]) => Promise<RosterRegistrationsRead>
): Promise<RosterRegistrationsRead> {
  if (!features.rosterRegistrationsFromReplica || dogIds.length === 0) return readServer(dogIds);

  let local: Record<string, unknown>[];
  try {
    const [metadata, lastCompletedSyncAt] = await Promise.all([
      replicatedDogRegistrationsTable.getSyncMetadata(),
      replicatedDogRegistrationsTable.lastCompletedSyncAt(),
    ]);
    if (!replicaIsWhole(metadata) || !checkedRecently(lastCompletedSyncAt, Date.now())) {
      return readServer(dogIds);
    }
    local = await replicatedDogRegistrationsTable.getServerBackedRegistrationsForDogs(dogIds);
  } catch {
    // A replica that cannot be read is not an answer: the server read is the roster's authority.
    return readServer(dogIds);
  }

  const covered = new Set(local.map(row => String(row.dog_id)));
  const missing = dogIds.filter(id => !covered.has(id));
  if (missing.length === 0) {
    return { data: local, error: null, answered: 1, unreachableDogIds: [] };
  }
  const server = await readServer(missing);
  // The replica's rows stay even when the server could not answer for the rest: the read is
  // reported as failed through `error`, and the caller decides.
  return { ...server, data: [...local, ...(server.data ?? [])] };
}
