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
 * "Known current" is the sync's own record: a finished sync, not in error, within
 * `ROSTER_REPLICA_MAX_AGE_MS`, whose cached row count reached the server's count at that sync.
 * The registrations table keeps no per-account stamp, but only the dogs the server roster returned
 * are asked for, so another account's rows are never shown. Printed sheets, dog detail and reports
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
  'lastFullSyncAt' | 'lastIncrementalSyncAt' | 'syncStatus' | 'totalRows' | 'expectedRemoteRows'
>;

/** True when the registrations replica finished a recent sync that reached the server's row count. */
export function replicaIsCurrent(
  metadata: ReplicaSyncRecord | null | undefined,
  now: number
): boolean {
  if (!metadata || !(metadata.lastFullSyncAt > 0)) return false;
  if (metadata.syncStatus === 'error') return false;
  const lastSyncAt = Math.max(metadata.lastFullSyncAt, metadata.lastIncrementalSyncAt ?? 0);
  if (now - lastSyncAt > ROSTER_REPLICA_MAX_AGE_MS) return false;
  if (metadata.expectedRemoteRows === undefined) return true;
  return (metadata.totalRows ?? 0) >= metadata.expectedRemoteRows;
}

export async function readRosterRegistrations(
  dogIds: string[],
  readServer: (dogIds: string[]) => Promise<RosterRegistrationsRead>
): Promise<RosterRegistrationsRead> {
  if (!features.rosterRegistrationsFromReplica || dogIds.length === 0) return readServer(dogIds);

  let local: Record<string, unknown>[];
  try {
    const metadata = await replicatedDogRegistrationsTable.getSyncMetadata();
    if (!replicaIsCurrent(metadata, Date.now())) return readServer(dogIds);
    local = await replicatedDogRegistrationsTable.getRegistrationsForDogs(dogIds);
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
  return { ...server, data: server.data ? [...local, ...server.data] : server.data };
}
