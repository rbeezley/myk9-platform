/**
 * MYK9-2591: "Add number" on a held dog goes to the dog's registration panel when the dog is
 * loaded and to the Registration number needed list otherwise. It never opens the Change
 * handler sheet.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryFormChecklist } from '../EntryFormChecklist';
import type { FormChecklist } from '../formChecklist';

const held: EntryManagementEntry = {
  id: 'entry-1',
  registrationId: 'registration-1',
  entryNumber: 'entry-1',
  showId: 'show 1',
  dogId: 'dog-1',
  dogName: 'Bean',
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
  awaitingRegistrationNumber: true,
};

const checklist: FormChecklist = {
  items: [
    {
      kind: 'registration-number',
      id: 'registration-number-dog-1',
      title: 'Bean needs a registration number',
      detail: '',
      entry: held,
    },
  ],
  done: [],
};

const payment = {
  openFullPayment: vi.fn(),
  openPartialPayment: vi.fn(),
  askMarkPaidOnline: vi.fn(),
};

function renderChecklist(
  door?: React.ComponentProps<typeof EntryFormChecklist>['registrationNumberDoor']
) {
  return render(
    <EntryFormChecklist
      checklist={checklist}
      onBulkStatusChange={vi.fn()}
      onOpenArmbandDialog={vi.fn()}
      registrationNumberDoor={door}
      payment={payment}
    />
  );
}

describe('EntryFormChecklist registration number item', () => {
  it('runs the registration panel opener when the dog is loaded', async () => {
    const open = vi.fn();
    const door = vi.fn(() => ({ kind: 'add' as const, open }));
    const { user } = renderChecklist(door);

    await user.click(
      within(screen.getByRole('region', { name: 'To finish this form' })).getByRole('button', {
        name: 'Add registration number for Bean',
      })
    );

    expect(door).toHaveBeenCalledWith(held);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('links to the Registration number needed list when the dog is not loaded', () => {
    renderChecklist(() => ({
      kind: 'link',
      href: '/shows/show%201/entries?tab=exceptions&exception=registration-needed',
    }));

    expect(screen.getByRole('link', { name: 'Add registration number for Bean' })).toHaveAttribute(
      'href',
      '/shows/show%201/entries?tab=exceptions&exception=registration-needed'
    );
  });

  it('falls back to the same link when no opener is wired, never the Change handler sheet', () => {
    renderChecklist();

    expect(screen.getByRole('link', { name: 'Add registration number for Bean' })).toHaveAttribute(
      'href',
      '/shows/show%201/entries?tab=exceptions&exception=registration-needed'
    );
    expect(screen.queryByText(/entry's menu/i)).not.toBeInTheDocument();
  });

  it('says the trial is not loaded, with no button, when the entry has no list row to open', () => {
    renderChecklist(() => ({ kind: 'unavailable' }));

    expect(
      screen.getByText(/trial is not loaded on this device. Reconnect so the show can load/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /add registration number/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /add registration number/i })).toBeNull();
  });
});
