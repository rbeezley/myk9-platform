import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { buildFormChecklist } from '../formChecklist';
import { groupEntriesByShowRegistration } from '../showRegistrationProjection';

// MYK9-2791: staff who may not record money are never pointed at a control they do not have.
const unpaidEntry: EntryManagementEntry = {
  id: 'e1',
  registrationId: 'enrollment-1',
  entryNumber: 'e1',
  armbandNumber: '1',
  showId: 'show-1',
  dogId: 'dog-1',
  dogName: 'Poppy',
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
};
const covered = { paidDollars: 25, remainingDollars: 0 };
const registration = () => ({
  ...groupEntriesByShowRegistration([unpaidEntry])[0]!,
  enrollmentId: 'enrollment-1',
});
const paymentItem = (canRecordPayment: boolean) =>
  buildFormChecklist(registration(), covered, new Set(), new Set(), canRecordPayment).items.find(
    item => item.kind === 'payment'
  );

describe('formChecklist payment guidance follows the record-money right (MYK9-2791)', () => {
  it('points a recorder at Change payment', () => {
    expect(paymentItem(true)?.detail).toContain('Use Change payment below');
  });

  it("points staff who cannot record at the show's secretary, never at Change payment", () => {
    const detail = paymentItem(false)?.detail ?? '';
    expect(detail).toContain("Ask the show's secretary");
    expect(detail).not.toContain('Change payment');
  });
});
