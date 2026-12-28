/**
 * Day-of Entry Queries
 *
 * Database queries for day-of-show entry operations:
 * - Class capacity checking
 * - Dog search for new entries
 */

import { supabase, logQuery, createDatabaseError } from '../supabaseClient';
import { requireShowEntriesSynced } from '../entries/requireShowEntriesSynced';
import {
  replicatedClassesTable,
  replicatedDogsTable,
  replicatedEntriesTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { trialSpotsLeftOnDevice } from '@/services/show-day/seatsOnDevice';
import { SEAT_HOLDING_ENTRY_STATUSES } from '@/utils/waitlistCountSelectors';
import type { DayOfEntryDogOwner } from './types';

function isNotDeleted(row: {
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;
}) {
  return !row.deletedAt && !row.deleted_at;
}

function isActiveDog(dog: { status?: string | null | undefined }) {
  return !dog.status || dog.status === 'active';
}

async function loadDayOfDogOwners(ownerIds: string[]): Promise<Map<string, DayOfEntryDogOwner>> {
  const uniqueOwnerIds = [...new Set(ownerIds)].filter(Boolean);
  if (uniqueOwnerIds.length === 0) return new Map();

  try {
    const { data, error } = await supabase
      .from('people')
      .select('id, first_name, last_name')
      .in('id', uniqueOwnerIds);

    if (error || !data) return new Map();

    return new Map(
      data.map(owner => [
        owner.id,
        {
          id: owner.id,
          first_name: owner.first_name,
          last_name: owner.last_name,
        },
      ])
    );
  } catch {
    return new Map();
  }
}

/**
 * Get classes with available capacity for day-of entries
 */
export const getClassesWithCapacity = async (showId: string) => {
  const startTime = Date.now();

  try {
    const trials = await replicatedTrialsTable.getTrialsByShow(showId);
    const trialIds = trials.map(t => t.id);

    if (trialIds.length === 0) {
      return { data: [], error: null };
    }

    // MYK9-761: accepted counts from a never-synced show would count only the
    // rows this device happened to write, and call a full class open.
    await requireShowEntriesSynced(showId);
    const [classesByTrial, showEntries, pendingMoves] = await Promise.all([
      Promise.all(trialIds.map(trialId => replicatedClassesTable.getClassesByTrial(trialId))),
      replicatedEntriesTable.getEntriesByShow(showId),
      // Only a trial's own limit needs these.
      trials.some(trial => trial.maxTotalEntries)
        ? replicatedEntriesTable.pendingMoveTargets()
        : [],
    ]);
    const classes = classesByTrial.flat().filter(isNotDeleted);
    const activeShowEntries = showEntries.filter(isNotDeleted);

    const spotsByTrial = new Map(
      trials.map(trial => [
        trial.id,
        trialSpotsLeftOnDevice(trial, classes, activeShowEntries, pendingMoves),
      ])
    );

    const classesWithCapacity = classes
      .map(cls => {
        const classNumber =
          (cls as { class_number?: string | null; classNumber?: string | null }).class_number ??
          (cls as { classNumber?: string | null }).classNumber ??
          null;
        const trialId = cls.trialId ?? cls.trial_id;
        // The seats the server's capacity gate counts (MYK9-754), not only
        // confirmed and checked-in.
        const accepted = activeShowEntries.filter(entry => {
          const entryClassId = entry.classId ?? entry.class_id;
          const status = entry.entryStatus ?? entry.entry_status ?? '';
          return entryClassId === cls.id && SEAT_HOLDING_ENTRY_STATUSES.has(status);
        }).length;
        const limit = cls.maxEntries ?? 999;

        return {
          id: cls.id,
          name: cls.name,
          class_number: classNumber,
          max_entries: cls.maxEntries ?? null,
          trial_id: trialId ?? '',
          accepted_count: accepted,
          available_spots: Math.max(0, limit - accepted),
          trial_available_spots: spotsByTrial.get(trialId ?? '') ?? null,
          element: cls.element ?? null,
          level: cls.level ?? null,
          section: cls.section ?? null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const duration = Date.now() - startTime;
    logQuery('classes', 'get_classes_with_capacity', duration);

    return { data: classesWithCapacity, error: null };
  } catch (error) {
    const duration = Date.now() - startTime;
    const dbError = createDatabaseError(error, 'classes', 'get_classes_with_capacity');
    logQuery('classes', 'get_classes_with_capacity', duration, dbError.message);
    return { data: [], error: dbError };
  }
};

/**
 * Search all dogs (for adding new entries)
 */
export const searchDogs = async (searchTerm: string) => {
  const startTime = Date.now();

  try {
    const dogs = await replicatedDogsTable.searchDogs(searchTerm);
    const matchedDogs = dogs.filter(dog => isActiveDog(dog) && isNotDeleted(dog)).slice(0, 20);
    const ownerIds = matchedDogs
      .map(dog => dog.ownerId)
      .filter((ownerId): ownerId is string => Boolean(ownerId));
    const owners = await loadDayOfDogOwners(ownerIds);
    const data = matchedDogs.map(dog => ({
      id: dog.id,
      name: dog.name,
      call_name: dog.callName ?? null,
      breed: dog.breed ?? null,
      owner: dog.ownerId ? (owners.get(dog.ownerId) ?? null) : null,
    }));

    const duration = Date.now() - startTime;
    logQuery('dogs', 'search_dogs', duration);

    return { data, error: null };
  } catch (error) {
    const duration = Date.now() - startTime;
    const dbError = createDatabaseError(error, 'dogs', 'search_dogs');
    logQuery('dogs', 'search_dogs', duration, dbError.message);
    return { data: [], error: dbError };
  }
};
