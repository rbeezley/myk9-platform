import type { Dog } from '@/types/dog-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { getEntryListHref } from './entryManagementViews';
import type { RegistrationNeededRow } from './registrationNeeded';

/**
 * Where the entry form checklist's "Add number" goes for one held entry (MYK9-2591):
 * the dog's own Add registration panel when the dog is loaded, otherwise the
 * Registration number needed list. Never the Change handler sheet.
 */
export type RegistrationNumberDoor =
  | { kind: 'add'; open: () => void }
  | { kind: 'link'; href: string }
  /** The trial (or its registry) is not on this device, so there is no list row to open either. */
  | { kind: 'unavailable' };

export function registrationNumberListHref(showId: string): string {
  return getEntryListHref(showId, 'registration-needed');
}

export function buildRegistrationNumberDoor(input: {
  rows: readonly RegistrationNeededRow[];
  /** The trials and dog roster the rows derive from have loaded, so an absent row means no trial. */
  ready: boolean;
  requestNumber: (dog: Dog, registryId: string) => void;
}): (entry: EntryManagementEntry) => RegistrationNumberDoor {
  return entry => {
    const row = input.rows.find(candidate => candidate.entry.id === entry.id);
    const dog = row?.dog;
    if (row && dog) return { kind: 'add', open: () => input.requestNumber(dog, row.registryId) };
    // No row once everything has loaded means the entry's trial is not on this device: the list
    // cannot show it either, and may read "No entries need a registration number".
    if (!row && input.ready) return { kind: 'unavailable' };
    return { kind: 'link', href: registrationNumberListHref(entry.showId) };
  };
}
