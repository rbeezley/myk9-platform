/**
 * The one waitlist read that is not in `reads.ts`: it decorates rows already read, so the callers
 * make one registrations read per list rather than one per class.
 */

import { logger } from '@/services/LoggingService';
import { replicatedDogRegistrationsTable } from '@/services/replication/ReplicatedDogRegistrationsTable';
import type { WaitlistEntry } from './reads';

/**
 * The same rows, each dog carrying its registered names for the Waitlist tab's search. They live
 * on the dog's registrations: `dogs.name` is a legacy alias that is NULL on new dogs and reads as
 * the call name. One registrations read for the whole list. If it fails the rows come back as
 * they were, so the list still shows and the search still matches call names.
 */
export const withRegisteredNames = async <T extends WaitlistEntry>(rows: T[]): Promise<T[]> => {
  try {
    const registrations = await replicatedDogRegistrationsTable.getRegistrationsForDogs([
      ...new Set(rows.map(row => row.dog_id)),
    ]);
    const names = new Map<string, string[]>();
    for (const registration of registrations) {
      const dogId = registration.dog_id as string;
      const name = registration.registered_name as string | null | undefined;
      if (name) names.set(dogId, [...(names.get(dogId) ?? []), name]);
    }
    return rows.map(row =>
      row.dog ? { ...row, dog: { ...row.dog, registered_names: names.get(row.dog_id) ?? [] } } : row
    );
  } catch (error) {
    logger.error('Error loading registered names:', 'secretary', {}, error as Error);
    return rows;
  }
};
