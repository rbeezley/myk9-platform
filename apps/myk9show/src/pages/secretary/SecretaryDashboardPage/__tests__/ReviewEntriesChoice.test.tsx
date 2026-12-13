import { act, render, screen } from '@testing-library/react';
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
  dialog: false,
  readData: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock('@/hooks/useEntryManagementData', () => ({
  useEntryManagementData: (...args: unknown[]) => {
    mocks.readData(...args);
    return mocks.data;
  },
}));
vi.mock('@tanstack/react-query', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock('@/hooks/useEntryManagementActions', () => ({
  useEntryManagementActions: () => ({
    isProcessing: false,
    handleStatusChange: vi.fn(),
    handleEnrollmentBulkStatusChange: vi.fn(),
  }),
}));
vi.mock('@/features/lifecycle-emails', () => ({
  useEntryDecisionLifecycleEmails: () => ({
    dialog: mocks.dialog ? <div data-testid="email-dialog" /> : null,
  }),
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

function renderChoice(live = true) {
  return render(
    <MemoryRouter>
      <ReviewEntriesChoice
        showId="show-1"
        showName="Spring Classic"
        live={live}
        fallback={<a href="/fallback">3 pending entries</a>}
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.useRealTimers();
  mocks.bulk.mockReset();
  mocks.readData.mockReset();
  mocks.invalidate.mockReset();
  mocks.dialog = false;
  mocks.online = true;
  mocks.showStatus = 'published';
});

describe('ReviewEntriesChoice', () => {
  it('Accept sends the form’s pending entries through the review screen’s email-aware status change', async () => {
    loaded([pending('e1', 'reg-1'), pending('e2', 'reg-1')]);
    renderChoice();
    await userEvent.click(screen.getByRole('button', { name: /^Accept \d+ entr/ }));
    expect(mocks.bulk).toHaveBeenCalledWith(
      ['e1', 'e2'],
      EntryStatus.ACCEPTED,
      undefined,
      expect.objectContaining({ successMessage: expect.any(Function) })
    );
    // The toast after the decision says what changed and what is left (MYK9-2963).
    const options = mocks.bulk.mock.calls[0]?.[3] as { successMessage: (n: number) => string };
    expect(options.successMessage(2)).toBe(
      "2 entries accepted. No entries to review. You're caught up."
    );
  });

  it('Waitlist and Decline send their own statuses', async () => {
    loaded([pending('e1', 'reg-1')]);
    renderChoice();
    await userEvent.click(screen.getByRole('button', { name: /^Waitlist \d+ entr/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Decline \d+ entr/ }));
    expect(mocks.bulk.mock.calls.map(call => [call[0], call[1]])).toEqual([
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
    expect(screen.getByRole('button', { name: /^Accept \d+ entr/ })).toBeDisabled();
  });

  it('reads the show without making it the Entries page’s remembered show', () => {
    loaded([pending('e1', 'reg-1')]);
    renderChoice();
    expect(mocks.readData).toHaveBeenCalledWith('show-1', { rememberShow: false });
  });

  it('names the show on the card', () => {
    loaded([pending('e1', 'reg-1')]);
    renderChoice();
    expect(screen.getByText(/Spring Classic ·/)).toBeInTheDocument();
  });

  it('keeps the decision-email preview mounted after the last form is decided', () => {
    mocks.dialog = true;
    loaded([]);
    renderChoice();
    expect(screen.getByTestId('email-dialog')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '3 pending entries' })).toBeInTheDocument();
  });

  describe('dashboard count', () => {
    function decideTheLastForm() {
      loaded([pending('e1', 'reg-1')]);
      const view = renderChoice();
      loaded([]);
      view.rerender(
        <MemoryRouter>
          <ReviewEntriesChoice showId="show-1" showName="Spring Classic" live fallback={<span />} />
        </MemoryRouter>
      );
      return view;
    }

    it('keeps an All reviewed card on screen after the last form, and does not re-read mid-visit', () => {
      vi.useFakeTimers();
      decideTheLastForm();
      expect(screen.getByTestId('review-entries-done')).toHaveTextContent('All entries reviewed');
      expect(screen.getByRole('link', { name: 'Open entries' })).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(60000);
      });
      expect(mocks.invalidate).not.toHaveBeenCalled();
    });

    it('re-reads the count when the card goes away with a change not yet read', () => {
      decideTheLastForm().unmount();
      expect(mocks.invalidate).toHaveBeenCalledTimes(1);
      expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['pending-entries'] });
    });

    it('is left alone when nothing was decided', () => {
      loaded([pending('e1', 'reg-1')]);
      renderChoice().unmount();
      expect(mocks.invalidate).not.toHaveBeenCalled();
    });

    it('does not say All reviewed when nothing was ever waiting', () => {
      loaded([]);
      renderChoice();
      expect(screen.queryByTestId('review-entries-done')).toBeNull();
      expect(screen.getByRole('link', { name: '3 pending entries' })).toBeInTheDocument();
    });
  });

  it('drops a retained link whose item has left the dashboard list when nothing was decided here', () => {
    loaded([]);
    const { container } = renderChoice(false);
    expect(container).toBeEmptyDOMElement();
  });
});
