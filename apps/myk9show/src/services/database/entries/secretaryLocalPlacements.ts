import { applyLocalPlacements } from '@/features/placements/applyLocalPlacements';
import {
  readLocalPlacements,
  updateLocalPlacements,
} from '@/features/placements/localPlacementStore';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { isOffline } from './handlerHydration';
import type { SecretaryEntry } from './secretaryTypes';

/** The row carries a local write the server has not acknowledged (the reads.ts pending signal). */
export function hasUnsyncedLocalWrite(entry: ReplicatedEntry): boolean {
  return entry._syncStatus !== undefined && entry._syncStatus !== 'synced';
}

/**
 * MYK9-3130: a class holding a score this device has not sent, with no connection, is placed by
 * the device itself (`applyLocalPlacements`) so the secretary can print it; the server's answer
 * replaces it after reconnecting (`reconcileLocalPlacements`). Entries are returned untouched
 * unless one of those cases holds.
 */
export async function withLocalPlacements(
  showId: string,
  replicated: readonly ReplicatedEntry[],
  data: SecretaryEntry[]
): Promise<SecretaryEntry[]> {
  const state = readLocalPlacements(showId);
  const unsyncedIds = new Set(replicated.filter(hasUnsyncedLocalWrite).map(entry => entry.id));
  const offline = isOffline();
  const hasState = Object.keys(state.snapshots).length > 0 || state.flips.length > 0;
  if (!hasState && !(offline && unsyncedIds.size > 0)) return data;

  const show = await replicatedShowsTable.getShowById(showId).catch(() => null);
  const result = applyLocalPlacements(data, {
    unsyncedIds,
    offline,
    isNationals: show?.isNationals === true,
    state,
  });
  if (Object.keys(result.snapshots).length > 0) {
    updateLocalPlacements(showId, current => ({
      ...current,
      snapshots: { ...current.snapshots, ...result.snapshots },
    }));
  }
  return result.entries;
}
