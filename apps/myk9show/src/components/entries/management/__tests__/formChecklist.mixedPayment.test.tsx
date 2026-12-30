import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { buildFormChecklist } from '../formChecklist';
import { EntryRegistrationQueue } from '../EntryRegistrationQueue';
import { groupEntriesByShowRegistration } from '../showRegistrationProjection';
import { formPaidParts, receivedDollars } from '../enrollmentPayment';

// MYK9-3800: two classes paid by card online ($30 each), a third paid in cash at the desk. The
// form's status says "cash" and its stored method says "card"; neither covers the whole $90.
function classEntry(
  id: string,
  overrides: Partial<EntryManagementEntry> = {}
): EntryManagementEntry {
  return {
    id,
    registrationId: 'enrollment-1',
    entryNumber: id,
    armbandNumber: '2064',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Poppy',
    ownerName: 'Alice Martin',
    ownerEmail: 'alice@example.com',
    handlerName: 'Alice Martin',
    classes: [],
    totalFee: 30,
    paidAmount: 30,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_BY_CASH,
    rawPaymentStatus: 'paid',
    paymentMethod: 'credit_card',
    enrollmentTotalAmount: 9000,
    enrollmentPaidAmount: 30,
    enrollmentCardCoveredCents: 6000,
    submittedAt: new Date('2026-07-01T13:42:00Z'),
    lastUpdated: new Date('2026-07-01T13:42:00Z'),
    ...overrides,
  };
}

const groupOf = (entries: EntryManagementEntry[]) => {
  const [group] = groupEntriesByShowRegistration(entries);
  if (!group) throw new Error('no group');
  return group;
};

const mixedForm = () =>
  groupOf([
    classEntry('e1'),
    classEntry('e2'),
    classEntry('e3', { paymentMethod: 'cash', enrollmentCardCoveredCents: 6000 }),
  ]);

const doneLine = (group: ReturnType<typeof groupOf>) =>
  buildFormChecklist(group, { paidDollars: receivedDollars(group), remainingDollars: 0 }).done;

function renderQueue(group: ReturnType<typeof groupOf>) {
  return render(
    <EntryRegistrationQueue
      groups={[group]}
      focusedKey={null}
      selectedKeys={new Set()}
      allSelected={false}
      partiallySelected={false}
      onFocus={vi.fn()}
      onToggle={vi.fn()}
      onToggleAll={vi.fn()}
      rangeStart={1}
      rangeEnd={1}
      total={1}
      pageIndex={0}
      pageCount={1}
      onPageChange={vi.fn()}
    />
  );
}

describe('a form paid by card and at the desk (MYK9-3800)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names each part in the form header instead of crediting the whole total to cash', () => {
    const done = doneLine(mixedForm());
    expect(done).toContain('$90.00 paid: $60.00 online, $30.00 at the desk');
    expect(done.join(' ')).not.toContain('paid by cash');
  });

  it('says both ways in the Entry Forms list instead of "Paid online"', () => {
    renderQueue(mixedForm());
    expect(screen.getByText('Paid online and at the desk')).toBeInTheDocument();
    expect(screen.queryByText('Paid online')).toBeNull();
  });

  it('still names the one method of a form paid only at the desk', () => {
    const group = groupOf([
      classEntry('e1', { paymentMethod: 'cash', enrollmentCardCoveredCents: 0 }),
    ]);
    expect(formPaidParts(group)).toBeNull();
    expect(
      buildFormChecklist({ ...group, totalAmount: 3000 }, { paidDollars: 30, remainingDollars: 0 })
        .done
    ).toContain('$30.00 paid by cash');
  });

  it('names no parts when the payment record did not load', () => {
    const group = groupOf([classEntry('e1', { enrollmentTotalAmount: null })]);
    expect(formPaidParts(group)).toBeNull();
  });
});
