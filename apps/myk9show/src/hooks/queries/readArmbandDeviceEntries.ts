import {
  replicatedClassesTable,
  replicatedDogRegistrationsTable,
  replicatedDogsTable,
  replicatedEntriesTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';
import { backfillMissingArmbands } from '@/services/database/entries/armbandBackfill';
import { mapReplicatedEntriesWithHandlerIdentity } from '@/services/database/entries/entryHandlerReadBoundary';

/** The show's entries on this device have never finished a download, so the copy may be empty. */
export class ArmbandDeviceCopyUnavailableError extends Error {
  constructor() {
    super('This device has no saved copy of the show entries yet.');
    this.name = 'ArmbandDeviceCopyUnavailableError';
  }
}

/**
 * MYK9-3138: the label rows from this device's copy of the show, in the same shape the server
 * read returns, so `mapEntryToArmbandLabelEntry` is the one mapping for both. Used only with no
 * internet.
 *
 * Reads the replica tables directly and never goes through the report reads: those fall back to
 * the server when a trial has no classes or a show has no entries, and run enrollment, junior
 * flag, owner profile and registration reads that retry for seconds offline, none of which a
 * label uses. A synced show that is genuinely empty reads as empty; a show this device never
 * finished downloading refuses instead (the replica may simply not have it yet).
 */
export async function readArmbandDeviceEntries(showId: string): Promise<Record<string, unknown>[]> {
  if (!(await hasShowEntriesSynced(showId))) throw new ArmbandDeviceCopyUnavailableError();

  const [trials, rawEntries, dogs] = await Promise.all([
    replicatedTrialsTable.getTrialsByShow(showId),
    replicatedEntriesTable.getEntriesByShow(showId),
    replicatedDogsTable.getAllDogs(),
  ]);
  const trialsById = new Map(trials.map(trial => [trial.id, trial]));
  const classLists = await Promise.all(
    trials.map(trial => replicatedClassesTable.getClassesByTrial(trial.id))
  );
  const trialIdByClass = new Map<string, string>();
  trials.forEach((trial, index) => {
    for (const cls of classLists[index] ?? []) trialIdByClass.set(cls.id, trial.id);
  });

  // Only soft-deleted rows are dropped here. Withdrawn, pulled and moved entries stay in the read
  // and are decided by the replica verdicts while the labels are open, so a put-back reappears
  // without reopening (the server read does the same).
  const entries = rawEntries.filter(entry => !(entry.deletedAt ?? entry.deleted_at));
  const dogsById = new Map(dogs.map(dog => [dog.id, dog]));
  const dogIds = [...new Set(entries.flatMap(entry => (entry.dogId ? [entry.dogId] : [])))];
  const registrations = await replicatedDogRegistrationsTable.getRegistrationsForDogs(dogIds);
  const registrationsByDog = new Map<string, Record<string, unknown>[]>();
  for (const registration of registrations) {
    const dogId = registration.dog_id as string | undefined;
    if (!dogId) continue;
    registrationsByDog.set(dogId, [...(registrationsByDog.get(dogId) ?? []), registration]);
  }

  const rows = await mapReplicatedEntriesWithHandlerIdentity(entries, dogsById, entry => ({
    id: entry.id,
    show_id: entry.showId ?? showId,
    dog_id: entry.dogId ?? null,
    class_id: entry.classId ?? null,
    armband: entry.armband ?? null,
    handler: entry.handler ?? null,
    handler_id: entry.handlerId ?? null,
    is_day_of_show: entry.isDayOfShow ?? false,
    entry_status: entry.entryStatus ?? null,
    check_in_status: entry.checkInStatus ?? entry.check_in_status ?? null,
    dog: entry.dogId
      ? {
          call_name: dogsById.get(entry.dogId)?.callName ?? entry.dogCallName ?? null,
          owner: null,
        }
      : null,
  }));
  // The same offline armband fill the check-in sheet uses, so a late entry whose armband has not
  // synced to its row still gets its label.
  const filled = await backfillMissingArmbands(rows);

  return filled.map(row => {
    const classId = (row.class_id as string | null) ?? null;
    const trial = classId ? trialsById.get(trialIdByClass.get(classId) ?? '') : undefined;
    const identity = row.handler_identity as { name: string | null } | undefined;
    return {
      id: row.id,
      dog_id: row.dog_id,
      armband: row.armband,
      is_day_of_show: row.is_day_of_show,
      entry_status: row.entry_status,
      check_in_status: row.check_in_status,
      // The handler as the check-in sheet prints it: assigned text, then assigned person, then
      // the owner, from the people this device already holds.
      handler: identity?.name ?? row.handler ?? null,
      handler_id: null,
      handler_person: null,
      dog: {
        call_name: (row.dog as { call_name?: string | null } | null)?.call_name ?? null,
        owner: null,
        registrations: registrationsByDog.get(row.dog_id as string) ?? [],
      },
      class: classId
        ? {
            id: classId,
            trial: trial ? { id: trial.id, date: trial.date, registry_id: trial.registryId } : null,
          }
        : null,
    };
  });
}
