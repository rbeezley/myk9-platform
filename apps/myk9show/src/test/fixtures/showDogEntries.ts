/** Orders and class rows for the show page's By dog and By day tests. */

import { fromPartial } from '@total-typescript/shoehorn';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryClass, MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';
import { withFixtureKind } from '@/test/fixtures/entryClassKind';

export const SATURDAY = new Date('2030-10-26T00:00:00');

export function makeClass(id: string, overrides: Partial<EntryClass> = {}): EntryClass {
  return withFixtureKind({
    id,
    entryStatus: EntryStatus.ACCEPTED,
    classId: `class-${id}`,
    name: `Class ${id}`,
    number: '101',
    fee: 25,
    status: 'entered',
    trialDate: SATURDAY,
    trialNumber: '1',
    trialTimezone: 'America/Chicago',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
    ...overrides,
  } as EntryClass);
}

export function makeEntry(
  id: string,
  dogName: string,
  classes: EntryClass[],
  overrides: Partial<MyEntry> = {}
): MyEntry {
  return fromPartial<MyEntry>({
    id,
    registrationId: `r-${id}`,
    showId: 'show-1',
    showName: 'Heartland Classic',
    showDate: SATURDAY,
    showEndDate: SATURDAY,
    location: { venue: 'Expo Hall', city: 'Tulsa', state: 'OK' },
    dogName,
    dogId: `dog-${dogName}`,
    armband: '10',
    classes,
    dogs: [],
    totalFee: 25,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2030-09-01'),
    lastUpdated: new Date('2030-09-02'),
    ...overrides,
  });
}
