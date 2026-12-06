import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { ReviewEntriesChoice } from '../ReviewEntriesChoice';

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  bulk: vi.fn(),
  online: true,
  showStatus: 'published',
}));

vi.mock('@/hooks/useEntryManagementData', () => ({ useEntryManagementData: () => mocks.data }));
vi.mock('@/hooks/useEntryManagementActions', () => ({
  useEntryManagementActions: () => ({
    isProcessing: false,
    handleStatusChange: vi.fn(),
    handleEnrollmentBulkStatusChange: vi.fn(),
  }),
}));
vi.mock('@/features/lifecycle-emails', () => ({
  useEntryDecisionLifecycleEmails: () => ({ dialog: <div data-testid="email-dialog" /> }),
}));
vi.mock('@/components/entries/management/useDecisionEmailedStatusChange', () => ({
  useDecisionEmailedStatusChange: () => ({
    onStatusChange: vi.fn(),
    onBulkStatusChange: mocks.bulk,
  }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => mocks.online }));
vi.mock('@/store/showStore', () => ({
  useShowStore: (select: (state: unknown) => unknown) =>
    select({ shows: [{ id: 'show-1', status: mocks.showStatus }] }),
}));

function pending(id: string, registrationId: string): EntryManagementEntry {
  return {
    id,
    registrationId,
    entryNumber: id,
    showId: 'show-1',
    dogId: `dog-${id}`,
    dogName: `Dog ${id}`,
    ownerName: 'Jane Ortiz',
    ownerEmail: 'jane@example.com',
    handlerName: 'Jane',
    classes: [
      { id: `${id}-c`, classId: 'c1', name: 'Novice A', number: '1', fee: 45, status: 'entered' },
    ],
    totalFee: 45,
    paidAmount: 0,
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date(2026, 6, 1),
    lastUpdated: new Date(2026, 6, 1),
    enrollmentTotalAmount: 4500,
    enrollmentPaidAmount: 0,
  };
}

function loaded(entries: EntryManagementEntry[]) {
  mocks.data = {
    entries,
    setEntries: vi.fn(),
    setError: vi.fn(),
    user: { id: 'user-1' },
    loadError: null,
    isLoading: false,
    loadedEntriesShowId: 'show-1',
  };
}

function renderChoice() {
  return render(
    <MemoryRouter>
      <ReviewEntriesChoice
        showId="show-1"
        showName="Spring Classic"
        fallback={<a href="/fallback">3 pending entries</a>}
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  mocks.bulk.mockReset();
  mocks.online = true;
  mocks.showStatus = 'published';
});

describe('ReviewEntriesChoice', () => {
  it('Accept sends the form’s pending entries through the review screen’s email-aware status change', async () => {
    loaded([pending('e1', 'reg-1'), pending('e2', 'reg-1')]);
    renderChoice();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(mocks.bulk).toHaveBeenCalledWith(['e1', 'e2'], EntryStatus.ACCEPTED);
  });

  it('Waitlist and Decline send their own statuses', async () => {
    loaded([pending('e1', 'reg-1')]);
    renderChoice();
    await userEvent.click(screen.getByRole('button', { name: 'Waitlist' }));
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(mocks.bulk.mock.calls).toEqual([
      [['e1'], EntryStatus.WAITLIST],
      [['e1'], EntryStatus.REJECTED],
    ]);
  });

  it('keeps the plain link until the show’s entries have loaded', () => {
    loaded([pending('e1', 'reg-1')]);
    mocks.data = { ...mocks.data, loadedEntriesShowId: null, isLoading: true };
    renderChoice();
    expect(screen.getByRole('link', { name: '3 pending entries' })).toBeInTheDocument();
    expect(screen.queryByTestId('review-entries-card')).toBeNull();
  });

  it('keeps the plain link when the read failed', () => {
    loaded([pending('e1', 'reg-1')]);
    mocks.data = { ...mocks.data, loadError: 'boom' };
    renderChoice();
    expect(screen.getByRole('link', { name: '3 pending entries' })).toBeInTheDocument();
  });

  it('keeps the plain link on a closed show, where accepting is blocked', () => {
    mocks.showStatus = 'completed';
    loaded([pending('e1', 'reg-1')]);
    renderChoice();
    expect(screen.queryByTestId('review-entries-card')).toBeNull();
    expect(screen.getByRole('link', { name: '3 pending entries' })).toBeInTheDocument();
  });

  it('shows the card disabled offline', () => {
    mocks.online = false;
    loaded([pending('e1', 'reg-1')]);
    renderChoice();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
  });
});
