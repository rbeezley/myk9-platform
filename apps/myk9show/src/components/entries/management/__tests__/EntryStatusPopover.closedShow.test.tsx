import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { ClosedShowEntryProvider } from '../ClosedShowEntryContext';
import { EntryStatusPopover } from '../EntryStatusPopover';

const entry: EntryManagementEntry = {
  id: 'entry-1',
  registrationId: 'registration-1',
  entryNumber: '#1',
  showId: 'show-1',
  dogId: 'dog-1',
  dogName: 'Fido',
  ownerName: 'Jane Smith',
  ownerEmail: 'jane@example.com',
  handlerName: 'Jane Smith',
  classes: [{ id: 'class-1', name: 'Novice A', number: '101', fee: 25, status: 'entered' }],
  totalFee: 25,
  paidAmount: 25,
  entryStatus: EntryStatus.PENDING,
  paymentStatus: PaymentStatus.PAID_ONLINE,
  submittedAt: new Date('2026-01-01'),
  lastUpdated: new Date('2026-01-01'),
};

async function openPopover(isShowClosed: boolean, onStatusChange = vi.fn()) {
  const user = userEvent.setup();
  render(
    <ClosedShowEntryProvider isShowClosed={isShowClosed}>
      <EntryStatusPopover entry={entry} entryClassName="Novice A" onStatusChange={onStatusChange} />
    </ClosedShowEntryProvider>
  );
  await user.click(screen.getByRole('button', { name: /change entry status for Fido/i }));
  return { user, onStatusChange };
}

describe('Accept on the entry status popover (MYK9-2622)', () => {
  it('is disabled with the reopen reason on a closed show and never fires', async () => {
    const { user, onStatusChange } = await openPopover(true);
    const accept = screen.getByRole('menuitem', { name: /accept/i });
    expect(accept).toBeDisabled();
    expect(screen.getByText('Reopen the show to accept entries.')).toBeInTheDocument();
    await user.click(accept);
    expect(onStatusChange).not.toHaveBeenCalled();
  });

  it('keeps Reject enabled on a closed show', async () => {
    await openPopover(true);
    expect(screen.getByRole('menuitem', { name: /reject/i })).toBeEnabled();
  });

  it('is enabled on an open show and dispatches the accept', async () => {
    const { user, onStatusChange } = await openPopover(false);
    const accept = screen.getByRole('menuitem', { name: /accept/i });
    expect(accept).toBeEnabled();
    expect(screen.queryByText('Reopen the show to accept entries.')).not.toBeInTheDocument();
    await user.click(accept);
    expect(onStatusChange).toHaveBeenCalledWith('entry-1', EntryStatus.ACCEPTED);
  });
});
