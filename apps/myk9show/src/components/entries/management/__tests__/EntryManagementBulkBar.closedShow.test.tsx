import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { ClosedShowEntryProvider } from '../ClosedShowEntryContext';
import { EntryManagementBulkBar } from '../EntryManagementBulkBar';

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

function renderBar(isShowClosed: boolean) {
  render(
    <ClosedShowEntryProvider isShowClosed={isShowClosed}>
      <EntryManagementBulkBar
        registrations={1}
        selectedEntries={[entry]}
        onBulkStatusChange={vi.fn()}
        onClear={vi.fn()}
        isResendDisabled={() => false}
        onBulkResend={vi.fn()}
        onExportSelected={vi.fn()}
      />
    </ClosedShowEntryProvider>
  );
  return screen.getByRole('button', { name: /^accept/i });
}

describe('bulk Accept on a closed show (MYK9-2622)', () => {
  it('is disabled with the reopen reason', () => {
    const accept = renderBar(true);
    expect(accept).toBeDisabled();
    expect(screen.getByText('Reopen the show to accept entries.')).toBeVisible();
  });

  it('is enabled on an open show', () => {
    const accept = renderBar(false);
    expect(accept).toBeEnabled();
    expect(screen.queryByText('Reopen the show to accept entries.')).not.toBeInTheDocument();
  });
});
