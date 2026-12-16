import { readReportEntries } from './readReportEntries';
import { readTrialClassRows } from './useShowClassRows';
import { getTrialsByShow } from '@/services/database/trials';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';

/** The show's entries on this device have never finished a download, so the copy may be empty. */
export class ArmbandDeviceCopyUnavailableError extends Error {
  constructor() {
    super('This device has no saved copy of the show entries yet.');
    this.name = 'ArmbandDeviceCopyUnavailableError';
  }
}

interface TrialRow {
  id: string;
  date?: string | null;
  registry_id?: string | null;
}

/**
 * MYK9-3138: the label rows from this device's copy of the show, in the same shape the server
 * read returns, so `mapEntryToArmbandLabelEntry` is the one mapping for both. Used only with no
 * internet. Same replica read the check-in sheet and catalog print from, so a late entry taken
 * offline is in it. A show this device never finished downloading refuses instead of reading as
 * an empty show.
 */
export async function readArmbandDeviceEntries(showId: string): Promise<Record<string, unknown>[]> {
  if (!(await hasShowEntriesSynced(showId))) throw new ArmbandDeviceCopyUnavailableError();

  const { data: trialData, error } = await getTrialsByShow(showId);
  if (error) throw error;
  const trials = (trialData ?? []) as unknown as TrialRow[];
  const trialsById = new Map(trials.map(trial => [trial.id, trial]));
  const classRows = (await readTrialClassRows(trials.map(trial => trial.id))) as unknown as Array<{
    id: string;
    trial_id?: string | null;
  }>;
  const trialIdByClass = new Map(classRows.map(cls => [cls.id, cls.trial_id ?? null]));

  const { entries } = await readReportEntries({
    showId,
    trialId: 'all',
    classId: 'all',
    replicaNoticed: true,
  });

  return entries.map(entry => {
    const row = entry as unknown as Record<string, unknown>;
    const classId = (row.class_id as string | null | undefined) ?? null;
    const trialId = classId ? (trialIdByClass.get(classId) ?? null) : null;
    const trial = trialId ? trialsById.get(trialId) : undefined;
    return {
      id: row.id,
      dog_id: row.dog_id,
      armband: row.armband,
      is_day_of_show: row.is_day_of_show,
      entry_status: row.entry_status,
      check_in_status: row.check_in_status,
      // The entry's handler as the check-in sheet prints it: the read boundary already applied
      // assigned text, then assigned person, then the owner.
      handler: entry.handler_identity?.name ?? row.handler ?? null,
      handler_id: null,
      handler_person: null,
      dog: {
        call_name: entry.dog?.call_name ?? row.dog_call_name ?? null,
        owner: null,
        registrations: entry.dog?.registrations ?? [],
      },
      class: classId
        ? {
            id: classId,
            trial: trial
              ? { id: trial.id, date: trial.date ?? null, registry_id: trial.registry_id ?? null }
              : null,
          }
        : null,
    };
  });
}
