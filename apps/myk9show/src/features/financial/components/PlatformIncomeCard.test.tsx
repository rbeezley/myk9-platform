import { fireEvent, screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { PlatformFinancialOverview } from './usePlatformFinancialOverview';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import type { RefundRequest } from '@/features/admin-system-health/refundRequestsPresentation';

const overviewState: {
  data: PlatformFinancialOverview | undefined;
  isLoading: boolean;
  isError: boolean;
  fetchStatus: string;
} = {
  data: undefined,
  isLoading: false,
  isError: false,
  fetchStatus: 'idle',
};
const refetchOverview = vi.fn();

vi.mock('./usePlatformFinancialOverview', () => ({
  usePlatformFinancialOverview: () => ({ ...overviewState, refetch: refetchOverview }),
}));

// The two site-admin reads the all-clear needs, plus connectivity. Each starts
// read and empty, so the existing cases below still see the all-clear.
const refundState: { data: RefundRequest[] | undefined; error: unknown; fetchStatus: string } = {
  data: [],
  error: null,
  fetchStatus: 'idle',
};
const alertsState: { data: OperatorAlert[] | undefined; error: unknown; fetchStatus: string } = {
  data: [],
  error: null,
  fetchStatus: 'idle',
};
const online = { value: true };
vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: () => refundState,
}));
vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: () => alertsState,
}));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => online.value }));

import { PlatformIncomeCard } from './PlatformIncomeCard';

function overview(overrides: Partial<PlatformFinancialOverview> = {}): PlatformFinancialOverview {
  return {
    summary: {
      scope: 'platform',
      entryAccounting: { lines: [], totals: {} } as never,
      platformIncome: {
        onlineCollectedCents: 100000,
        grossPlatformFeeCents: 10000,
        netPlatformIncome: {
          availableCents: 8500,
          pendingResidualCents: 0,
          pendingOrderCount: 0,
        },
        processingFeePendingCount: 0,
        refundedCents: 2000,
        clubFundedRefundedCents: 0,
        platformFundedRefundedCents: 2000,
        makeWholeRefundedCents: 0,
        snapshotMissingCount: 0,
        nonEntry: {
          orderCount: 0,
          grossCents: 0,
          refundedCents: 0,
          makeWholeRefundedCents: 0,
          netCents: 0,
        },
      },
      chargeVerification: {
        feeBreakdownCount: 0,
        noFeeBreakdownCount: 0,
        pendingNetCount: 0,
        snapshotMissingCount: 0,
      },
      payoutSettlement: {
        payoutCount: 2,
        completedCents: 50000,
        pendingCents: 30000,
        failedCents: 0,
        failedCount: 0,
        outstandingCents: 30000,
      },
    },
    attention: {
      failedTransferCount: 0,
      missingPlatformFeeSnapshotCount: 0,
      totalCount: 0,
    },
    detailTruncated: false,
    ...overrides,
  };
}

describe('PlatformIncomeCard', () => {
  beforeEach(() => {
    overviewState.data = undefined;
    overviewState.isLoading = false;
    overviewState.isError = false;
    overviewState.fetchStatus = 'idle';
    refundState.data = [];
    refundState.error = null;
    refundState.fetchStatus = 'idle';
    alertsState.data = [];
    alertsState.error = null;
    alertsState.fetchStatus = 'idle';
    online.value = true;
  });

  it('shows a loading skeleton while the summary is in flight', () => {
    overviewState.isLoading = true;
    const { container } = render(<PlatformIncomeCard />);
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });

  it('surfaces an error, not a fake $0, when the RPC throws (e.g. unauthorized caller)', () => {
    overviewState.isError = true;
    render(<PlatformIncomeCard />);
    expect(
      screen.getByText(/Could not load platform financial reconciliation/i)
    ).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetchOverview).toHaveBeenCalledTimes(1);
  });

  it('renders financial figures as one labeled overview instead of a repeated card grid', () => {
    overviewState.data = overview();
    render(<PlatformIncomeCard />);

    const overviewGroup = screen.getByRole('group', { name: /platform income overview/i });
    expect(overviewGroup).toBeInTheDocument();
    expect(within(overviewGroup).getAllByText('How this is calculated')).toHaveLength(3);
  });

  it('presents online collected, gross fee income, and net income as three separate figures with formula labels', () => {
    overviewState.data = overview();
    render(<PlatformIncomeCard />);

    expect(screen.getByText('Online collected')).toBeInTheDocument();
    expect(screen.getByText('$1000.00')).toBeInTheDocument();
    expect(screen.getByText(/Gross charged − post-hoc refunds/)).toBeInTheDocument();

    expect(screen.getByText('Gross platform-fee income')).toBeInTheDocument();
    expect(screen.getByText('$100.00')).toBeInTheDocument();
    expect(screen.getByText(/platform-fee snapshot on each online order/)).toBeInTheDocument();

    expect(screen.getByText('Net platform income')).toBeInTheDocument();
    expect(screen.getByText('$85.00')).toBeInTheDocument();
    expect(
      screen.getByText(/captured Stripe processing fees − refunds the platform funded/)
    ).toBeInTheDocument();
    // MYK9-997: club-funded refunds are named as excluded.
    expect(
      screen.getByText(/secretary refunds come out of the club's payout and are not subtracted/)
    ).toBeInTheDocument();
  });

  it('renders a negative net income as-is (absorbed refunds exceeded fee income), not clamped or hidden', () => {
    overviewState.data = overview({
      summary: {
        ...overview().summary,
        platformIncome: {
          ...overview().summary.platformIncome,
          netPlatformIncome: {
            availableCents: -5180,
            pendingResidualCents: 0,
            pendingOrderCount: 0,
          },
        },
      },
    });
    render(<PlatformIncomeCard />);
    expect(screen.getByText('Net platform income')).toBeInTheDocument();
    expect(screen.getByText('$-51.80')).toBeInTheDocument();
    // Not clamped to zero, not swapped for a pending placeholder.
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
    expect(screen.queryByText(/Pending/)).not.toBeInTheDocument();
  });

  // ── ROOT FIX (review finding 2). This used to assert the whole figure read
  // "Pending (4)". One uncaptured fee latched the platform-wide net forever,
  // because nothing retries the fee capture. It must now show a real net over
  // the captured orders AND name the excluded residual.
  it('shows an available net plus a labeled pending residual when a processing fee is uncaptured', () => {
    overviewState.data = overview({
      summary: {
        ...overview().summary,
        platformIncome: {
          ...overview().summary.platformIncome,
          netPlatformIncome: {
            availableCents: 8500,
            pendingResidualCents: 1200,
            pendingOrderCount: 4,
          },
          processingFeePendingCount: 4,
        },
      },
    });
    render(<PlatformIncomeCard />);

    // The headline is a real number, not a "Pending" placeholder.
    expect(screen.getByText('Net platform income so far')).toBeInTheDocument();
    expect(screen.getByText('$85.00')).toBeInTheDocument();
    // ...and the excluded part is stated explicitly, never silently zeroed.
    expect(
      screen.getByText(/Excludes 4 orders whose Stripe processing fee is not captured yet/)
    ).toBeInTheDocument();
    expect(screen.getByText(/up to \$12\.00 of fee income still to net out/)).toBeInTheDocument();
  });

  it('drops the "so far" qualifier and the residual note when nothing is pending', () => {
    overviewState.data = overview();
    render(<PlatformIncomeCard />);
    expect(screen.getByText('Net platform income')).toBeInTheDocument();
    expect(screen.queryByText(/Excludes/)).not.toBeInTheDocument();
  });

  // ── ROOT FIX (review finding 3): non-entry refunds are visible.
  it('shows one-time (non-entry) payments NET of refunds, as their own figure', () => {
    overviewState.data = overview({
      summary: {
        ...overview().summary,
        platformIncome: {
          ...overview().summary.platformIncome,
          nonEntry: {
            orderCount: 3,
            grossCents: 7500,
            refundedCents: 4000,
            makeWholeRefundedCents: 250,
            netCents: 3250,
          },
        },
      },
    });
    render(<PlatformIncomeCard />);
    expect(screen.getByText('One-time payments (net)')).toBeInTheDocument();
    expect(screen.getByText('$32.50')).toBeInTheDocument();
    expect(screen.getByText(/\$75\.00 gross, less \$42\.50 refunded/)).toBeInTheDocument();
  });

  it('omits the one-time payments figure entirely when there are none', () => {
    overviewState.data = overview();
    render(<PlatformIncomeCard />);
    expect(screen.queryByText('One-time payments (net)')).not.toBeInTheDocument();
  });

  it('carries no liability figure of its own', () => {
    // This card used to show a second "owed" number — pending + processing +
    // failed transfers, i.e. only shows that already HAVE a payout record. It
    // sat ~200px from the ledger's all-shows figure, legitimately disagreed
    // with it, and nothing said why. Deleted in favour of the complete one on
    // the page; the failed transfers it broke out are still counted in
    // Reconciliation attention below.
    overviewState.data = overview();
    render(<PlatformIncomeCard />);
    expect(screen.queryByText(/owed/i)).not.toBeInTheDocument();
    expect(screen.getByText(/No reconciliation attention items/i)).toBeInTheDocument();
  });

  it('shows a calm "no attention" state when there is no genuine drift', () => {
    overviewState.data = overview();
    render(<PlatformIncomeCard />);
    expect(screen.getByText(/No reconciliation attention items/i)).toBeInTheDocument();
  });

  it('lists only fact-grounded attention categories that have a nonzero count', () => {
    overviewState.data = overview({
      attention: {
        failedTransferCount: 2,
        missingPlatformFeeSnapshotCount: 1,
        totalCount: 3,
      },
    });
    render(<PlatformIncomeCard />);
    expect(screen.getByText('Failed transfers: 2')).toBeInTheDocument();
    expect(screen.getByText('Missing platform-fee snapshots: 1')).toBeInTheDocument();
    // The inference-based rows are gone from the UI entirely.
    expect(screen.queryByText(/Charge mismatches/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Refund ledger drift/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Unrecorded refunds/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No reconciliation attention items/i)).not.toBeInTheDocument();
  });

  it('warns that counts are a floor when the detail walk was truncated', () => {
    overviewState.data = overview({ detailTruncated: true });
    render(<PlatformIncomeCard />);
    expect(screen.getByText(/Showing a partial scan/i)).toBeInTheDocument();
  });
  describe('"Everything ties out" needs proof from every source (MYK9-2538)', () => {
    const ALL_CLEAR = /Everything ties out/;
    const moneyAlert: OperatorAlert = {
      id: 'a1',
      createdAt: '2026-11-27T10:00:00Z',
      source: 'stripe-webhook',
      severity: 'error',
      title: 'Payout transfer failed',
      detail: null,
      dedupeKey: null,
      resolvedAt: null,
      resolvedBy: null,
    };

    it('says everything ties out when all four sources were read and are empty', () => {
      overviewState.data = overview();
      render(<PlatformIncomeCard />);
      expect(screen.getByText(ALL_CLEAR)).toBeInTheDocument();
    });

    it('withholds it and names a waiting refund', () => {
      overviewState.data = overview();
      refundState.data = [{ id: 'r1' } as RefundRequest];
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(screen.getByText('1 refund request is open.')).toBeInTheDocument();
    });

    it('withholds it and names an open money alert', () => {
      overviewState.data = overview();
      alertsState.data = [moneyAlert];
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(screen.getByText('1 money alert is still open.')).toBeInTheDocument();
    });

    it('withholds it and names orders still missing a processing fee', () => {
      overviewState.data = overview({
        summary: {
          ...overview().summary,
          platformIncome: {
            ...overview().summary.platformIncome,
            netPlatformIncome: {
              availableCents: 8500,
              pendingResidualCents: 1200,
              pendingOrderCount: 2,
            },
          },
        },
      });
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(
        screen.getByText('2 orders are still missing a Stripe processing fee.')
      ).toBeInTheDocument();
    });

    it('lists the other open sources beside the reconciliation badges', () => {
      overviewState.data = overview({
        attention: { failedTransferCount: 1, missingPlatformFeeSnapshotCount: 0, totalCount: 1 },
      });
      alertsState.data = [moneyAlert];
      render(<PlatformIncomeCard />);
      expect(screen.getByText('Failed transfers: 1')).toBeInTheDocument();
      expect(screen.getByText('1 money alert is still open.')).toBeInTheDocument();
    });

    it.each([
      [
        'the refund queue failed',
        () => ((refundState.data = undefined), (refundState.error = new Error('x'))),
      ],
      [
        'the refund queue is loading',
        () => ((refundState.data = undefined), (refundState.fetchStatus = 'fetching')),
      ],
      [
        'the alerts read failed',
        () => ((alertsState.data = undefined), (alertsState.error = new Error('x'))),
      ],
      ['the alerts read is paused', () => (alertsState.fetchStatus = 'paused')],
      ['the reconciliation read is paused', () => (overviewState.fetchStatus = 'paused')],
    ])('says it could not check when %s', (_label, arrange) => {
      overviewState.data = overview();
      arrange();
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(
        screen.getByText(/^Could not check .*, so this is not an all-clear\.$/)
      ).toBeInTheDocument();
    });

    it('a truncated scan with everything else empty is not an all-clear and says it was partial', () => {
      overviewState.data = overview({ detailTruncated: true });
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(screen.queryByText(/No reconciliation attention items/)).not.toBeInTheDocument();
      expect(
        screen.getByText('The reconciliation scan was partial, so this is not an all-clear.')
      ).toBeInTheDocument();
    });

    it('offline with a cached zero count does not claim zero, and says it is a last read', () => {
      overviewState.data = overview();
      online.value = false;
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(/No reconciliation attention items/)).not.toBeInTheDocument();
      expect(
        screen.getByText('These reconciliation figures are from the last successful read.')
      ).toBeInTheDocument();
    });

    it('a reconciliation error still shows an open money alert beside the error card', () => {
      overviewState.isError = true;
      alertsState.data = [moneyAlert];
      render(<PlatformIncomeCard />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not load platform financial reconciliation.'
      );
      expect(screen.getByText('1 money alert is still open.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    });

    it('a reconciliation error with nothing else open shows the error card and no all-clear', () => {
      overviewState.isError = true;
      render(<PlatformIncomeCard />);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(screen.queryByText(/No reconciliation attention items/)).not.toBeInTheDocument();
    });

    it('while loading, shows what the other sources know and never an all-clear', () => {
      overviewState.isLoading = true;
      alertsState.data = [moneyAlert];
      render(<PlatformIncomeCard />);
      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.getByText('1 money alert is still open.')).toBeInTheDocument();
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
    });

    it('never says it from cached data while offline', () => {
      overviewState.data = overview();
      online.value = false;
      render(<PlatformIncomeCard />);
      expect(screen.queryByText(ALL_CLEAR)).not.toBeInTheDocument();
      expect(
        screen.getByText(
          'Could not check the reconciliation figures, the refund queue and money alerts, so this is not an all-clear.'
        )
      ).toBeInTheDocument();
    });
  });
});
