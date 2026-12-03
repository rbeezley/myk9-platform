import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { buildFormChecklist } from '../formChecklist';
import { groupEntriesByShowRegistration } from '../showRegistrationProjection';

const entry = (
  id: string,
  overrides: Partial<EntryManagementEntry> = {}
): EntryManagementEntry => ({
  id,
  registrationId: 'enrollment-1',
  entryNumber: id,
  armbandNumber: id.slice(-1),
  showId: 'show-1',
  dogId: `dog-${id}`,
  dogName: `Dog ${id}`,
  ownerName: 'Alice Martin',
  ownerEmail: 'alice@example.com',
  handlerName: 'Alice Martin',
  classes: [],
  totalFee: 25,
  paidAmount: 0,
  entryStatus: EntryStatus.ACCEPTED,
  paymentStatus: PaymentStatus.PENDING,
  submittedAt: new Date('2026-07-01T13:42:00Z'),
  lastUpdated: new Date('2026-07-01T13:42:00Z'),
  ...overrides,
});

const unresolved = (id: string) =>
  entry(id, { moneyRootUnresolved: true, movedFromEntryId: 'source-entry' });

const paymentItems = (entries: EntryManagementEntry[]) =>
  buildFormChecklist(groupEntriesByShowRegistration(entries)[0]!, {
    paidDollars: 0,
    remainingDollars: 0,
    amountUnknown: true,
  }).items.filter(item => item.kind === 'payment');

describe('buildFormChecklist for an unresolved move-up (MYK9-2740)', () => {
  it('lists no unpaid entry when the only entry is an unresolved move-up', () => {
    expect(paymentItems([unresolved('e1')])).toEqual([
      expect.objectContaining({
        title: 'Amount not available',
        detail: 'The payment record has not loaded, so whether anything is due is not known.',
      }),
    ]);
  });

  it('lists only the independently due sibling', () => {
    expect(paymentItems([unresolved('e1'), entry('e2')])).toEqual([
      expect.objectContaining({
        title: 'Amount not available',
        detail: expect.stringContaining('1 of 2 entries unpaid'),
      }),
    ]);
  });
});
