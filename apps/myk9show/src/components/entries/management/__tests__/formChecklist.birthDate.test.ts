import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { dogsWithoutBirthDate, hasBirthDate } from '@/features/dogs/birthDate';
import { buildFormChecklist } from '../formChecklist';
import { groupEntriesByShowRegistration } from '../showRegistrationProjection';

const entry = (
  id: string,
  dogName: string,
  overrides: Partial<EntryManagementEntry> = {}
): EntryManagementEntry => ({
  id,
  registrationId: 'registration-1',
  entryNumber: id,
  armbandNumber: id.slice(-1),
  showId: 'show-1',
  dogId: `dog-${id}`,
  dogName,
  ownerName: 'Alice Martin',
  ownerEmail: 'alice@example.com',
  handlerName: 'Alice Martin',
  classes: [],
  totalFee: 25,
  paidAmount: 25,
  entryStatus: EntryStatus.ACCEPTED,
  paymentStatus: PaymentStatus.PAID_ONLINE,
  submittedAt: new Date('2026-07-01T13:42:00Z'),
  lastUpdated: new Date('2026-07-01T13:42:00Z'),
  confirmationNumber: 'MYK9-1001',
  ...overrides,
});

const registration = groupEntriesByShowRegistration([
  entry('e1', 'Pepper'),
  entry('e2', 'Bean'),
  entry('e3', 'Pepper', { dogId: 'dog-e1' }),
])[0]!;
const money = { paidDollars: 75, remainingDollars: 0 };
const dobItems = (missing: string[]) =>
  buildFormChecklist(registration, money, new Set(), new Set(missing)).items.filter(
    item => item.kind === 'date-of-birth'
  );

describe('buildFormChecklist date of birth warning (MYK9-2648)', () => {
  it('warns once per dog with no date of birth, naming the dog and the minimum age', () => {
    expect(dobItems(['dog-e1'])).toMatchObject([
      {
        id: 'date-of-birth-dog-e1',
        title: 'Pepper has no date of birth',
        detail: expect.stringContaining('6-month minimum age'),
      },
    ]);
  });

  it('clears once the dog has a date, and says nothing while the roster is unknown', () => {
    expect(dobItems([])).toEqual([]);
    expect(buildFormChecklist(registration, money).items).toEqual([]);
  });

  it('never blocks: it adds no payment, review or missing-information item', () => {
    const kinds = buildFormChecklist(registration, money, new Set(), new Set(['dog-e1'])).items.map(
      item => item.kind
    );
    expect(kinds).toEqual(['date-of-birth']);
  });
});

describe('dogsWithoutBirthDate', () => {
  it('lists only dogs with no usable date, whichever field holds it', () => {
    expect(hasBirthDate({ dateOfBirth: '', birthDate: '  ' })).toBe(false);
    expect(hasBirthDate({ birthDate: '2024-01-02' })).toBe(true);
    expect(
      dogsWithoutBirthDate([
        { id: 'a', dateOfBirth: '2024-01-02' },
        { id: 'b' },
        { id: 'c', dateOfBirth: null, birthDate: '' },
      ])
    ).toEqual(new Set(['b', 'c']));
  });
});
