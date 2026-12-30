// MYK9-3745: a reminder link names one payout; the block shows that decision or says why not.
import { screen, within } from '@testing-library/react';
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
  onRetry = vi.fn(),
  isFetchedAfterMount = true
) {
  render(
    <WaitingForYouBlock
      ledger={{
        rows,
        isLoading: false,
        isError: false,
        isFetchedAfterMount,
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

  // Cached rows are not yet this visit's answer, and nothing is hidden meanwhile.
  it('marks no card until the ledger is read on this visit, and hides none', () => {
    open('payout-two', undefined, undefined, false);

    expect(screen.getByText(/may be waiting for your approval/i)).toBeInTheDocument();
    expect(screen.getByText(/approve and hold turn on/i)).toBeInTheDocument();
    const cards = screen.getAllByTestId('waiting-payout');
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card).not.toHaveAttribute('aria-current');
    for (const button of screen.getAllByRole('button', { name: /^(Approve|Hold)/ })) {
      expect(button).toBeDisabled();
    }
  });

  it('keeps the card when the status read would fail', () => {
    statuses.known = false;
    open('payout-two');

    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(2);
  });

  it('asks the status again after a failed read', async () => {
    statuses.known = false;
    open('payout-old');

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(statuses.retry).toHaveBeenCalledTimes(1);
  });

  it('marks only the payout the link names', async () => {
    open('payout-two');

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

    expect(screen.getByRole('status')).toHaveTextContent('payout record no longer exists');
    expect(screen.getAllByTestId('waiting-payout')).toHaveLength(2);
  });

  it('never calls a still-waiting payout finished', async () => {
    statuses.value = new Map([['payout-old', 'awaiting_approval']]);
    open('payout-old');

    expect(screen.getByRole('status')).toHaveTextContent('still needs you');
  });

  // The ledger can be five minutes old while the payout read is fresh.
  it('never says nothing is waiting beside a payout that still needs you, and can reread', async () => {
    statuses.value = new Map([['payout-new', 'awaiting_approval']]);
    const { onRetry } = open('payout-new', []);

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('still needs you');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('never says nothing is waiting while the linked payout is unchecked', async () => {
    statuses.known = false;
    open('payout-new', []);

    expect(screen.queryByText(NOTHING_WAITING)).not.toBeInTheDocument();
  });

  it('says nothing is waiting once the linked payout is known to be finished', async () => {
    statuses.value = new Map([['payout-new', 'completed']]);
    open('payout-new', []);

    expect(screen.getByText(NOTHING_WAITING)).toBeInTheDocument();
  });

  it('says it could not check rather than guess', async () => {
    statuses.known = false;
    open('payout-old');

    expect(screen.getByRole('status')).toHaveTextContent('could not check');
  });
});
