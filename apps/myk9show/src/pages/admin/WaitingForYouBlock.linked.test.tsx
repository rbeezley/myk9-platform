// MYK9-3745: a reminder link names one payout; the block shows that decision or says why not.
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { LedgerRow } from '@/features/payments/payoutLedger';

const statuses = vi.hoisted(() => ({ value: new Map<string, string>(), known: true }));

vi.mock('@/features/admin-system-health/useReminderPayouts', () => ({
  useReminderPayoutStatuses: (ids: string[]) => ({
    payouts: statuses.known
      ? { asked: new Set(ids), statuses: statuses.value, readAt: Date.now() }
      : null,
    isLoading: false,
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
  rows: LedgerRow[] = [row('s1', 'payout-one'), row('s2', 'payout-two')]
) {
  const onRetry = vi.fn();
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
    statuses.value = new Map();
    statuses.known = true;
    scrolled.length = 0;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  it('marks only the payout the link names', () => {
    open('payout-two');

    const [first, second] = screen.getAllByTestId('waiting-payout');
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(within(second!).getByText(/from your reminder/i)).toBeInTheDocument();
    expect(first).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(scrolled).toEqual([second]);
  });

  it('says a removed payout has no record, and keeps the others listed', () => {
    open('payout-old');

    expect(screen.getByRole('status')).toHaveTextContent('payout record no longer exists');
    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(2);
  });

  it('never calls a still-waiting payout finished', () => {
    statuses.value = new Map([['payout-old', 'awaiting_approval']]);
    open('payout-old');

    expect(screen.getByRole('status')).toHaveTextContent('still needs you');
  });

  // The ledger can be five minutes old while the payout read is fresh.
  it('never says nothing is waiting beside a payout that still needs you, and rereads', () => {
    statuses.value = new Map([['payout-new', 'awaiting_approval']]);
    const { onRetry } = open('payout-new', []);

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('still needs you');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('never says nothing is waiting while the linked payout is unchecked', () => {
    statuses.known = false;
    open('payout-new', []);

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
  });

  it('says nothing is waiting once the linked payout is known to be finished', () => {
    statuses.value = new Map([['payout-new', 'completed']]);
    const { onRetry } = open('payout-new', []);

    expect(screen.getByText(NOTHING_WAITING)).toBeInTheDocument();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('says it could not check rather than guess', () => {
    statuses.known = false;
    open('payout-old');

    expect(screen.getByRole('status')).toHaveTextContent('could not check');
  });
});
