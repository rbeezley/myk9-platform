import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { OperatorAlertsSection } from './OperatorAlertsSection';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';
import {
  useOperatorAlerts,
  useResolveOperatorAlert,
} from '@/features/admin-system-health/useOperatorAlerts';

vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: vi.fn(),
  useResolveOperatorAlert: vi.fn(),
  OPERATOR_ALERTS_QUERY_KEY: ['admin', 'system-health', 'operator-alerts'],
}));

const reminderPayouts = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('@/features/admin-system-health/useReminderPayouts', () => ({
  useReminderPayouts: () => reminderPayouts.value,
}));

vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockedUseOperatorAlerts = vi.mocked(useOperatorAlerts);
const mockedUseResolveOperatorAlert = vi.mocked(useResolveOperatorAlert);
const mockedUseRefundRequests = vi.mocked(useRefundRequests);
const mockedToastError = vi.mocked(toast.error);

type QueryResult = ReturnType<typeof useOperatorAlerts>;
type MutationResult = ReturnType<typeof useResolveOperatorAlert>;

function queryState(partial: {
  data?: OperatorAlert[];
  isLoading?: boolean;
  error?: unknown;
}): QueryResult {
  return {
    data: partial.data,
    isLoading: partial.isLoading ?? false,
    error: partial.error ?? null,
  } as unknown as QueryResult;
}

function alert(overrides: Partial<OperatorAlert> = {}): OperatorAlert {
  return {
    id: 'alert-1',
    createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    source: 'stripe-webhook',
    severity: 'warn',
    title: 'Unmatched refund for payment intent pi_123 — no order found',
    detail: { paymentIntentId: 'pi_123', chargeId: 'ch_456', refundedAmountCents: 5000 },
    dedupeKey: 'evt_789',
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  };
}

function mockRefundQueue(ids: string[] | 'unread' | 'error', dataUpdatedAt = Date.now()) {
  mockedUseRefundRequests.mockReturnValue({
    dataUpdatedAt,
    data: ids === 'unread' || ids === 'error' ? undefined : ids.map(id => ({ id })),
    error: ids === 'error' ? new Error('denied') : null,
  } as unknown as ReturnType<typeof useRefundRequests>);
}

const refundAlert = (over: Partial<OperatorAlert> = {}) =>
  alert({
    id: 'alert-refund',
    title: 'Refund awaiting approval',
    detail: { refund_request_id: 'rr-1' },
    dedupeKey: 'refund-request-rr-1',
    ...over,
  });

describe('OperatorAlertsSection', () => {
  const mutateAsync = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    reminderPayouts.value = null;
    mockedUseOperatorAlerts.mockReset();
    mockedUseResolveOperatorAlert.mockReset();
    mutateAsync.mockClear();
    mockRefundQueue([]);
    mockedToastError.mockClear();
    mockedUseResolveOperatorAlert.mockReturnValue({
      mutateAsync,
      isPending: false,
    } as unknown as MutationResult);
  });

  it('renders an unresolved alert with source, severity, title, detail, and age', () => {
    mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [alert()] }));

    render(<OperatorAlertsSection />);

    expect(screen.getByText(/stripe-webhook/)).toBeInTheDocument();
    expect(
      screen.getByText('Unmatched refund for payment intent pi_123 — no order found')
    ).toBeInTheDocument();
    // Ids and field names are not printed; the amount is, in words. Raw text is behind Technical details.
    expect(
      screen.queryByText(/paymentIntentId|refundedAmountCents|ch_456/)
    ).not.toBeInTheDocument();
    expect(screen.getByText('Refunded amount: $50.00')).toBeInTheDocument();
    expect(screen.getByText(/min ago/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resolve/i })).toBeInTheDocument();
  });

  // MYK9-2402: an urgent alert says what its phone page did; an ordinary one says nothing.
  it("shows an urgent alert's phone page and leaves ordinary alerts without one", () => {
    mockedUseOperatorAlerts.mockReturnValue(
      queryState({
        data: [
          alert({
            id: 'urgent-1',
            title: 'Payout failed',
            page: {
              state: 'paged',
              attempts: 1,
              pagedAt: new Date(Date.now() - 3 * 60 * 1000).toISOString(),
              remindedAt: null,
              reminder: null,
              accepted: 2,
              failed: 0,
              devices: 2,
            },
          }),
          alert({ id: 'plain-1', source: 'cron-process-payouts', title: 'Something else' }),
        ],
      })
    );

    render(<OperatorAlertsSection />);

    const lines = screen.getAllByTestId('operator-alert-page');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent('Phone alert accepted by 2 devices 3 min ago');
  });

  it('calls the resolve RPC when the resolve button is clicked', async () => {
    mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [alert({ id: 'alert-42' })] }));

    const { user } = render(<OperatorAlertsSection />);

    await user.click(screen.getByRole('button', { name: /resolve/i }));

    expect(mutateAsync).toHaveBeenCalledWith('alert-42');
  });

  it('leads with payout amounts and reveals complete diagnostics without resolving', async () => {
    mockedUseOperatorAlerts.mockReturnValue(
      queryState({
        data: [
          alert({
            title: 'Reconciled payout amount mismatch: Heartland Scent Work Classic',
            detail: {
              html: `<p>Show <code>dededede-0000-0000-0000-000000000010</code> was reconciled to existing transfer
        <code>tr_example</code> for $90.00, but today's recompute from entries says $60.00 is owed.</p>
        <p>Review the transfer before resolving.</p>`,
            },
          }),
        ],
      })
    );
    const { user } = render(<OperatorAlertsSection />);
    expect(screen.getByText(/Reconciled payout amount mismatch: Heartland/)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Existing payout: $90.00. Recalculated amount owed: $60.00. Review this payout before resolving.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/dededede/)).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Technical details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText(/dededede.*tr_example.*Review the transfer before resolving\./)
    ).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Hide technical details' }));
    expect(screen.queryByText(/dededede/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeEnabled();
  });

  it('retains full unknown diagnostics inside a repeated occurrence as plain text', async () => {
    const html = `<p>${'Diagnostic '.repeat(30)}<code>last_identifier</code></p><img src=x onerror=alert(1)>`;
    mockedUseOperatorAlerts.mockReturnValue(
      queryState({ data: [alert({ id: 'a', detail: { html } }), alert({ id: 'b', detail: null })] })
    );
    const { user, container } = render(<OperatorAlertsSection />);
    await user.click(screen.getByRole('button', { name: 'Show 2 occurrences' }));
    expect(screen.queryByText(/last_identifier/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Technical details' }));
    expect(screen.getByText(/last_identifier/)).toBeInTheDocument();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText('No further detail recorded.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Resolve' })).toHaveLength(2);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('shows an error toast (and does not leave an unhandled rejection) when the resolve RPC fails', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('resolve failed'));
    mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [alert({ id: 'alert-42' })] }));

    const { user } = render(<OperatorAlertsSection />);

    await user.click(screen.getByRole('button', { name: /resolve/i }));

    await waitFor(() => {
      // SA-026: the toast shows a friendly message, never the raw error text
      // ('resolve failed'), so Postgres/PostgREST internals aren't leaked.
      expect(mockedToastError).toHaveBeenCalledWith('Failed to resolve alert. Please try again.');
      expect(mockedToastError).not.toHaveBeenCalledWith(expect.stringContaining('resolve failed'));
    });
    // The resolve button must re-enable after the failure (existing finally block).
    expect(screen.getByRole('button', { name: /resolve/i })).not.toBeDisabled();
  });

  it('shows an explicit empty state when there are no unresolved alerts', () => {
    mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [] }));

    render(<OperatorAlertsSection />);

    expect(screen.getByText(/no unresolved alerts/i)).toBeInTheDocument();
  });

  // The cap now counts distinct TYPES: grouping already folds one incident's
  // repeats into a single row, so what this guards is many unrelated things
  // being wrong at once.
  it('caps the visible list at five alert types behind a Show all toggle', async () => {
    const alerts = Array.from({ length: 7 }, (_, i) =>
      alert({ id: `alert-${i}`, title: `Alert type ${i}` })
    );
    mockedUseOperatorAlerts.mockReturnValue(queryState({ data: alerts }));

    const { user } = render(<OperatorAlertsSection />);

    expect(screen.getAllByRole('button', { name: /^resolve$/i })).toHaveLength(5);

    await user.click(screen.getByRole('button', { name: /show all 7 alert types/i }));

    expect(screen.getAllByRole('button', { name: /^resolve$/i })).toHaveLength(7);
    expect(screen.getByRole('button', { name: /show fewer/i })).toBeInTheDocument();
  });

  it('renders a loading state while fetching', () => {
    mockedUseOperatorAlerts.mockReturnValue(queryState({ isLoading: true }));

    render(<OperatorAlertsSection />);

    expect(screen.getByRole('status', { name: /loading.*alerts/i })).toBeInTheDocument();
  });

  it('renders an error state when the query fails', () => {
    mockedUseOperatorAlerts.mockReturnValue(queryState({ error: new Error('boom') }));

    render(<OperatorAlertsSection />);

    expect(screen.getByText(/couldn.t load/i)).toBeInTheDocument();
  });
  // Money-path writers emit repeating pairs, so one incident arrives as a wall
  // of near-identical rows. Each occurrence is a DISTINCT refund, so the rows
  // collapse for reading but every Resolve stays per-alert.
  describe('grouping repeated alert types', () => {
    function repeats(n: number, over: Partial<OperatorAlert> = {}) {
      return Array.from({ length: n }, (_, i) =>
        alert({
          id: `alert-${over.title ?? 'x'}-${i}`,
          createdAt: new Date(Date.now() - (i + 1) * 60 * 60 * 1000).toISOString(),
          ...over,
        })
      );
    }

    it('collapses four occurrences into one row with a count', () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({ data: repeats(4, { title: 'Cart overflow charge auto-refunded' }) })
      );

      render(<OperatorAlertsSection />);

      expect(screen.getAllByText('Cart overflow charge auto-refunded')).toHaveLength(1);
      expect(screen.getByText('4')).toBeInTheDocument();
      // Collapsed: no per-alert Resolve is reachable until the group is opened.
      expect(screen.queryByRole('button', { name: /^resolve$/i })).not.toBeInTheDocument();
    });

    it('reveals one Resolve per occurrence when the group is opened', async () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({ data: repeats(4, { title: 'Cart overflow charge auto-refunded' }) })
      );

      const { user } = render(<OperatorAlertsSection />);
      await user.click(screen.getByRole('button', { name: /show 4 occurrences/i }));

      expect(screen.getAllByRole('button', { name: /^resolve$/i })).toHaveLength(4);
    });

    it('offers no bulk resolve - each occurrence is a separate refund', () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({ data: repeats(4, { title: 'Cart overflow charge auto-refunded' }) })
      );

      render(<OperatorAlertsSection />);

      expect(screen.queryByRole('button', { name: /resolve all/i })).not.toBeInTheDocument();
    });

    it('leaves a lone alert as a plain row, with no count or expander', () => {
      mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [alert()] }));

      render(<OperatorAlertsSection />);

      expect(screen.getByRole('button', { name: /^resolve$/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /occurrences/i })).not.toBeInTheDocument();
    });

    it('keeps distinct titles in separate groups', () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({
          data: [
            ...repeats(2, { title: 'Cart overflow charge auto-refunded' }),
            ...repeats(2, { title: 'Paid cart had overflow lines' }),
          ],
        })
      );

      render(<OperatorAlertsSection />);

      expect(screen.getByText('Cart overflow charge auto-refunded')).toBeInTheDocument();
      expect(screen.getByText('Paid cart had overflow lines')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /show 2 occurrences/i })).toHaveLength(2);
    });
  });
  // MYK9-2538: an alert about something still live opens it instead of Resolve.
  describe('live alerts', () => {
    it('shows an open button and no Resolve for a payout waiting for approval', () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({
          data: [
            alert({
              source: 'cron-process-payouts',
              title: 'Payout waiting for your approval: Spring Show',
              dedupeKey: 'payout-awaiting-approval-p1',
            }),
          ],
        })
      );

      render(<OperatorAlertsSection />);

      expect(screen.queryByRole('button', { name: /^resolve$/i })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open this payout' })).toHaveAttribute(
        'href',
        '/admin/payouts?payout=p1#waiting-for-you'
      );
    });

    it('explains a reminder whose payout is gone and offers Resolve', () => {
      reminderPayouts.value = { asked: new Set(['p1']), statuses: new Map(), readAt: Date.now() };
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({
          data: [
            alert({
              source: 'cron-process-payouts',
              title: 'Payout waiting for your approval: Spring Show',
              dedupeKey: 'payout-awaiting-approval-p1',
            }),
          ],
        })
      );

      render(<OperatorAlertsSection />);

      expect(screen.getByText(/payout record no longer exists/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^resolve$/i })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Open this payout' })).not.toBeInTheDocument();
    });

    it('opens the club Payments tab for a live payouts-off alert', () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({
          data: [
            alert({
              title: 'Stripe turned off payouts for Club A',
              dedupeKey: 'payouts-turned-off-club-1-evt_1',
              detail: {
                lifecycle: 'live',
                live_subject: { kind: 'club_payments', club_id: 'club-1' },
              },
            }),
          ],
        })
      );

      render(<OperatorAlertsSection />);

      expect(screen.queryByRole('button', { name: /^resolve$/i })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open club payments' })).toHaveAttribute(
        'href',
        '/clubs/club-1?tab=payments'
      );
    });

    it('keeps Resolve on a one-off alert', () => {
      mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [alert()] }));

      render(<OperatorAlertsSection />);

      expect(screen.getByRole('button', { name: /^resolve$/i })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^open/i })).not.toBeInTheDocument();
    });

    it('keeps Resolve on a live alert that has nothing to open', () => {
      mockedUseOperatorAlerts.mockReturnValue(
        queryState({ data: [alert({ detail: { lifecycle: 'live' } })] })
      );

      render(<OperatorAlertsSection />);

      expect(screen.getByRole('button', { name: /^resolve$/i })).toBeInTheDocument();
    });

    it('keeps Resolve on a refund alert whose request is gone from the queue', () => {
      mockRefundQueue(['rr-other']);
      mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [refundAlert()] }));

      render(<OperatorAlertsSection />);

      expect(screen.getByText('Refund awaiting approval')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^resolve$/i })).toBeInTheDocument();
    });

    it('offers no Resolve on a refund alert newer than the last queue read', () => {
      mockRefundQueue(['rr-other'], Date.now() - 60 * 60 * 1000);
      mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [refundAlert()] }));

      render(<OperatorAlertsSection />);

      expect(screen.getByText('Refund awaiting approval')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^resolve$/i })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open Waiting for you' })).toBeInTheDocument();
    });

    it.each(['unread', 'error'] as const)(
      'offers no Resolve on a refund alert while the queue is %s',
      state => {
        mockRefundQueue(state);
        mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [refundAlert()] }));

        render(<OperatorAlertsSection />);

        expect(screen.getByText('Refund awaiting approval')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^resolve$/i })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Open Waiting for you' })).toBeInTheDocument();
      }
    );

    it('does not list a refund alert whose request is waiting in the queue', () => {
      mockRefundQueue(['rr-1']);
      mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [refundAlert(), alert()] }));

      render(<OperatorAlertsSection />);

      expect(screen.queryByText('Refund awaiting approval')).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^resolve$/i })).toHaveLength(1);
      expect(screen.getByTestId('alerts-count-line')).toHaveTextContent(
        '1 operator alert is unresolved, not counting 1 shown as an open refund request.'
      );
    });

    it('has no count line when no alert was left out', () => {
      mockRefundQueue(['rr-other']);
      mockedUseOperatorAlerts.mockReturnValue(queryState({ data: [refundAlert(), alert()] }));

      render(<OperatorAlertsSection />);

      expect(screen.queryByTestId('alerts-count-line')).not.toBeInTheDocument();
    });
  });
});
