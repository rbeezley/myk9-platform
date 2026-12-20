import { loadDogRegistrations } from '@/services/database/dogs/reads';
import type { ReportDbEntry } from '@/lib/reports/types';
import type { ReportHydrationCache } from './reportHydrationCache';

/**
 * The one registration join for printed sheets: each entry's dog gets its registrations
 * (`loadDogRegistrations`: server first, the device copy offline). Reports and the class card's
 * print fingerprint (`usePrintedSheetEntries`) both call this, so they cannot disagree on which
 * registration number a sheet prints (MYK9-2103).
 */
export type DogRegistrationsRead = Awaited<ReturnType<typeof loadDogRegistrations>>;

/** The network half: keyed on the entries' original dog ids, so it can start before any other hydration step. */
export async function fetchDogRegistrations(
  entries: ReportDbEntry[],
  cache?: ReportHydrationCache | undefined
): Promise<DogRegistrationsRead | null> {
  const dogIds = [
    ...new Set(entries.map(entry => entry.dog_id).filter((id): id is string => Boolean(id))),
  ];
  if (dogIds.length === 0) return null;
  if (!cache) return loadDogRegistrations(dogIds);
  // Only a complete server answer is kept: the device copy (offline) is never complete.
  return cache.read(
    'registrations',
    dogIds,
    () => loadDogRegistrations(dogIds),
    read => read.registrationsReadComplete
  );
}

/** The pure half: merge a finished read into the entries. A null read means there were no dog ids. */
export function applyDogRegistrations(
  entries: ReportDbEntry[],
  read: DogRegistrationsRead | null
): { entries: ReportDbEntry[]; registrationsReadComplete: boolean } {
  if (!read) return { entries, registrationsReadComplete: true };
  const { byDog, registrationsReadComplete } = read;

  return {
    entries: entries.map(entry => {
      if (!entry.dog_id) return entry;
      const dog = entry.dog ?? { id: entry.dog_id };
      return {
        ...entry,
        dog: {
          ...dog,
          registrations: byDog.get(entry.dog_id) ?? [],
        },
      };
    }),
    registrationsReadComplete,
  };
}

export async function attachDogRegistrations(
  entries: ReportDbEntry[]
): Promise<{ entries: ReportDbEntry[]; registrationsReadComplete: boolean }> {
  return applyDogRegistrations(entries, await fetchDogRegistrations(entries));
}
