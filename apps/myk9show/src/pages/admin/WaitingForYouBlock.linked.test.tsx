// MYK9-3745: a reminder link names one payout; the block shows that decision or says why not.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import type { LedgerRow } from '@/features/payments/payoutLedger';

const statuses = vi.hoisted(() => ({
  value: new Map<string, string>(),
  known: true,
  loading: false,
  retry: vi.fn(),
}));

vi.mock('@/features/admin-system-health/useReminderPayouts', () => ({
  useReminderPayoutStatuses: (ids: string[]) => ({
    payouts:
      statuses.known && !statuses.loading
        ? { asked: new Set(ids), statuses: statuses.value, readAt: Date.now() }
        : null,
    isLoading: statuses.loading,
    retry: statuses.retry,
  }),
}));
vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: () => ({ data: [], error: null, dataUpdatedAt: Date.now() }),
}));
vi.mock('./RefundRequestsSection', () => ({ RefundRequestsSection: () => null }));
vi.mock('@/features/payments/usePayoutApprovalActions', () => ({
  useApprovePayout: () => ({ mutate: vi.fn(), isPending: false }),
  useHoldPayout: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => true }));

import { NOTHING_WAITING, WaitingForYouBlock } from './WaitingForYouBlock';

function row(showId: string, payoutId: string): LedgerRow {
  return {
    showId,
    showName: 'Spring Trial',
    clubId: 'c1',
    clubName: 'Club One',
    showUnavailable: false,
    onlineCollectedCents: 3000,
    refundedCents: 0,
    uncollectedRefundCents: 0,
    uncollectedRefundCount: 0,
    unresolvedRefundDecisionCount: 0,
    netOwedCents: 3000,
    netOwedSource: 'transfer',
    computedNetCents: 3000,
    settleDate: '2026-11-20',
    payoutStatus: 'awaiting_approval',
    stripeTransferId: null,
    payout: {
      id: payoutId,
      amountCents: 3000,
      approvedAt: null,
      approvedAmountCents: null,
      approvedStripeAccountId: null,
      holdReason: null,
      approvalResetReason: null,
      destination: { stripeAccountId: 'acct_1', payoutsEnabled: true },
    },
  };
}

function open(
  payoutId: string,
  rows: LedgerRow[] = [row('s1', 'payout-one'), row('s2', 'payout-two')],
  onRetry = vi.fn()
) {
  render(
    <WaitingForYouBlock
      ledger={{
        rows,
        isLoading: false,
        isError: false,
        onRetry,
      }}
    />,
    { initialRoute: `/admin/payouts?payout=${payoutId}#waiting-for-you` }
  );
  return { onRetry };
}

describe('WaitingForYouBlock reminder link', () => {
  // jsdom has no scrollIntoView; put back whatever was there.
  const original = Element.prototype.scrollIntoView;
  const scrolled: Element[] = [];

  beforeEach(() => {
    statuses.value = new Map([
      ['payout-one', 'awaiting_approval'],
      ['payout-two', 'awaiting_approval'],
    ]);
    statuses.known = true;
    statuses.loading = false;
    statuses.retry.mockClear();
    scrolled.length = 0;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  const checked = () =>
    waitFor(() => expect(screen.queryByText(/checking the payout/i)).not.toBeInTheDocument());

  // The ledger can be five minutes old, so its card is not offered unchecked.
  it('offers no approval for the linked payout until its status is read', () => {
    statuses.loading = true;
    open('payout-two');

    expect(screen.getByRole('status')).toHaveTextContent('may be waiting for your approval');
    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(1);
  });

  // A slow read must not leave the card hidden with no way forward.
  it('offers a retry while the status read has not answered', async () => {
    statuses.loading = true;
    open('payout-two', []);

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(statuses.retry).toHaveBeenCalledTimes(1);
  });

  it('withholds a listed card the fresh read says is gone', () => {
    statuses.value = new Map([['payout-one', 'awaiting_approval']]);
    const { onRetry } = open('payout-two');

    expect(screen.getByRole('status')).toHaveTextContent('payout record no longer exists');
    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('does not reread a ledger that already lists the payout', () => {
    const { onRetry } = open('payout-two');

    expect(onRetry).not.toHaveBeenCalled();
  });

  it('keeps the card when its status cannot be read', () => {
    statuses.known = false;
    open('payout-two');

    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(2);
    expect(screen.getByRole('status')).toHaveTextContent('could not check');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('marks only the payout the link names', async () => {
    open('payout-two');
    await checked();

    const [first, second] = screen.getAllByTestId('waiting-payout');
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(within(second!).getByText(/from your reminder/i)).toBeInTheDocument();
    expect(first).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // The block first, while checking, then the card itself.
    expect(scrolled.at(-1)).toBe(second);
  });

  it('says a removed payout has no record, and keeps the others listed', async () => {
    open('payout-old');
    await checked();

    expect(screen.getByRole('status')).toHaveTextContent('payout record no longer exists');
    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(2);
  });

  it('never calls a still-waiting payout finished', async () => {
    statuses.value = new Map([['payout-old', 'awaiting_approval']]);
    open('payout-old');
    await checked();

    expect(screen.getByRole('status')).toHaveTextContent('still needs you');
  });

  // The ledger can be five minutes old while the payout read is fresh.
  it('never says nothing is waiting beside a payout that still needs you, and rereads', async () => {
    statuses.value = new Map([['payout-new', 'awaiting_approval']]);
    const { onRetry } = open('payout-new', []);
    await checked();

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('still needs you');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('never says nothing is waiting while the linked payout is unchecked', async () => {
    statuses.known = false;
    open('payout-new', []);
    await checked();

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
  });

  it('says nothing is waiting once the linked payout is known to be finished', async () => {
    statuses.value = new Map([['payout-new', 'completed']]);
    open('payout-new', []);
    await checked();

    expect(screen.getByText(NOTHING_WAITING)).toBeInTheDocument();
  });

  it('says it could not check rather than guess', async () => {
    statuses.known = false;
    open('payout-old');
    await checked();

    expect(screen.getByRole('status')).toHaveTextContent('could not check');
  });
});
