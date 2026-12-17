import { supabase, logQuery, createDatabaseError } from '../supabaseClient';
import { resolveStartNumber } from '@/utils/armbandUtils';
import {
  replicatedArmbandsTable,
  type ReplicatedArmband,
} from '@/services/replication/ReplicatedArmbandsTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';

/**
 * Returns the string representation of the highest assigned armband for a show,
 * sorted numerically. Reads the replicated armbands table (source of truth),
 * not entries.
 * Text ordering is broken for multi-digit numbers, so we fetch all and sort in JS.
 */
function getMaxArmbandNumber(data: ReplicatedArmband[]): string | null {
  if (data.length === 0) return null;

  const nums = data.map(r => parseInt(r.armbandNumber, 10)).filter(n => !isNaN(n));

  return nums.length === 0 ? null : String(Math.max(...nums));
}

async function fetchMaxArmbandForShow(showId: string): Promise<string | null> {
  return getMaxArmbandNumber(await replicatedArmbandsTable.getByShow(showId));
}

async function fetchStartingArmbandForShow(showId: string): Promise<number> {
  // MYK9-3137: the device's own copy of the show carries the starting number,
  // so the suggestion works with no signal. Only a show not on this device
  // asks the server, and a failed read there still fails (MYK9-1411).
  const cachedShow = await replicatedShowsTable.getShowById(showId).catch(() => null);
  const cachedStart = Number(cachedShow?.startingArmbandNumber);
  if (cachedShow && Number.isFinite(cachedStart) && cachedStart > 0) return cachedStart;

  const { data, error } = await supabase
    .from('shows')
    .select('starting_armband_number')
    .eq('id', showId)
    .maybeSingle();

  // MYK9-1411: a failed read must not look like "no starting number configured".
  // The 100 default is only for a successful read with a null or invalid value.
  if (error) {
    throw createDatabaseError(error, 'shows', 'fetch_starting_armband');
  }

  const start = Number(data?.starting_armband_number);
  return Number.isFinite(start) && start > 0 ? start : 100;
}

interface EntryArmbandTarget {
  id: string;
  showId: string;
  dogId: string;
  fromReplication: boolean;
}

async function getEntryArmbandTarget(entryId: string): Promise<EntryArmbandTarget | null> {
  const replicatedEntry = await replicatedEntriesTable.getEntryById(entryId);
  if (replicatedEntry?.dogId && replicatedEntry.showId) {
    return {
      id: replicatedEntry.id,
      showId: replicatedEntry.showId,
      dogId: replicatedEntry.dogId,
      fromReplication: true,
    };
  }

  // INTENT: Recover online secretary actions when Entry Management rendered a PostgREST fallback row
  // before the replicated entry store warmed; offline behavior still returns the existing error envelope.
  const { data, error } = await supabase
    .from('entries')
    .select('id, show_id, dog_id')
    .eq('id', entryId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data?.dog_id || !data.show_id) {
    return null;
  }

  return {
    id: data.id,
    showId: data.show_id,
    dogId: data.dog_id,
    fromReplication: false,
  };
}

/**
 * Set a specific armband number for an entry. The caller picks the number;
 * this function upserts the armbands row and syncs the entries.armband field.
 *
 * For auto-claiming the next available number, use claimNextArmband() from
 * the reads side of this module.
 */
export const setEntryArmband = async (entryId: string, armband: string) => {
  const startTime = Date.now();

  try {
    const entry = await getEntryArmbandTarget(entryId);

    if (!entry) {
      throw new Error('Entry not found');
    }

    await replicatedArmbandsTable.upsertAssignedArmband({
      showId: entry.showId,
      dogId: entry.dogId,
      armbandNumber: armband,
    });
    const data = await replicatedEntriesTable.updateArmbandForDogInShow(
      entry.showId,
      entry.dogId,
      armband,
      entry.fromReplication ? [] : [entry.id]
    );

    const duration = Date.now() - startTime;
    logQuery('entries', 'assign_armband', duration);

    return { data: { updated: data.updated, armband }, error: null };
  } catch (error) {
    const duration = Date.now() - startTime;
    const dbError = createDatabaseError(error, 'entries', 'assign_armband');
    logQuery('entries', 'assign_armband', duration, dbError.message);
    return { data: null, error: dbError };
  }
};

/** Returns the next available armband number for a show (numeric max + 1, or 1). */
export const getNextArmbandForShow = async (showId: string): Promise<number> => {
  const [maxArmband, startingArmband] = await Promise.all([
    fetchMaxArmbandForShow(showId),
    fetchStartingArmbandForShow(showId),
  ]);
  return resolveStartNumber(maxArmband, startingArmband);
};
