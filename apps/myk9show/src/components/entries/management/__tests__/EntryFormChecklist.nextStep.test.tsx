/**
 * MYK9-2970: only the form's next step is the filled button, and the next step is the first
 * item that offers an action: an informational row, or a payment item with nothing to record,
 * never takes the highlight from the item after it.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryFormChecklist } from '../EntryFormChecklist';
import { ClosedShowEntryProvider } from '../ClosedShowEntryContext';
import type { FormChecklist } from '../formChecklist';

const entry = (dogId: string, dogName: string): EntryManagementEntry => ({
  id: `entry-${dogId}`,
  registrationId: 'registration-1',
  entryNumber: `entry-${dogId}`,
  showId: 'show-1',
  dogId,
  dogName,
  ownerName: 'Alice Martin',
  ownerEmail: 'alice@example.com',
  handlerName: 'Alice Martin',
  classes: [],
  totalFee: 25,
  paidAmount: 25,
  entryStatus: EntryStatus.ACCEPTED,
  rawEntryStatus: 'confirmed',
  paymentStatus: PaymentStatus.PAID_BY_CHECK,
  submittedAt: new Date('2026-07-12T13:42:00Z'),
  lastUpdated: new Date('2026-07-12T13:42:00Z'),
});

const payment = {
  openFullPayment: vi.fn(),
  openPartialPayment: vi.fn(),
  askMarkPaidOnline: vi.fn(),
};

const isFilled = (button: HTMLElement) => button.className.includes('bg-primary');

function renderChecklist(checklist: FormChecklist, isShowClosed = false) {
  render(
    <ClosedShowEntryProvider isShowClosed={isShowClosed}>
      <EntryFormChecklist
        checklist={checklist}
        onBulkStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        payment={payment}
      />
    </ClosedShowEntryProvider>
  );
  return within(screen.getByRole('region', { name: 'To finish this form' }));
}

describe('EntryFormChecklist next step', () => {
  it('fills the armband button when no earlier item offers an action', () => {
    const list = renderChecklist({
      items: [
        { kind: 'missing-information', id: 'missing', title: 'Missing details', detail: '' },
        {
          kind: 'payment',
          id: 'payment',
          title: '$10.00 due',
          detail: '',
          canRecord: false,
        } as FormChecklist['items'][number],
        {
          kind: 'armband',
          id: 'armband-1',
          title: 'Bean needs an armband',
          detail: '',
          entry: entry('dog-1', 'Bean'),
        },
        {
          kind: 'armband',
          id: 'armband-2',
          title: 'Rex needs an armband',
          detail: '',
          entry: entry('dog-2', 'Rex'),
        },
      ],
      done: [],
    });

    expect(isFilled(list.getByRole('button', { name: 'Assign armband to Bean' }))).toBe(true);
    expect(isFilled(list.getByRole('button', { name: 'Assign armband to Rex' }))).toBe(false);
  });

  it('passes the highlight to the armband when a closed show disables Accept', () => {
    const list = renderChecklist(
      {
        items: [
          {
            kind: 'review',
            id: 'review',
            title: '1 entry needs review',
            detail: '',
            entryIds: ['e1'],
            entries: [{ id: 'e1', dogName: 'Ranger', where: '' }],
          },
          {
            kind: 'armband',
            id: 'armband-1',
            title: 'Bean needs an armband',
            detail: '',
            entry: entry('dog-1', 'Bean'),
          },
        ],
        done: [],
      },
      true
    );

    const accept = list.getByRole('button', { name: /^Accept this entry/ });
    expect(accept).toBeDisabled();
    expect(isFilled(accept)).toBe(false);
    expect(isFilled(list.getByRole('button', { name: 'Assign armband to Bean' }))).toBe(true);
  });
});
