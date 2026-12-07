import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import { render, screen, userEvent, waitFor, within } from '@/test/utils/testUtils';
import { RefundRequestsSection } from './RefundRequestsSection';
import {
  useApproveRefundRequest,
  useRefundRequests,
  useResolveRefundRequest,
} from '@/features/admin-system-health/useRefundRequests';
import {
  approvalErrorMessage,
  resolutionErrorMessage,
  type RefundRequest,
} from '@/features/admin-system-health/refundRequestsPresentation';
import {
  CLUB_GONE,
  EXHIBITOR_GONE,
  EXHIBITOR_UNREADABLE,
  KNOWN_REFUND_REASONS,
  SHOW_GONE,
  SHOW_UNREADABLE,
  refundQueueKnownEmpty,
  refundQueueState,
  refundReasonText,
  type RefundNameLookup,
} from '@/features/admin-system-health/refundRequestNames';

vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: vi.fn(),
  useApproveRefundRequest: vi.fn(),
  useResolveRefundRequest: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// MYK9-2538: the names lookup, driven per test. `undefined` = still reading.
const names = vi.hoisted(() => ({ current: undefined as RefundNameLookup | undefined }));
vi.mock('@/features/admin-system-health/useRefundRequestNames', () => ({
  useRefundRequestNames: () => ({ data: names.current }),
}));

const mockedQuery = vi.mocked(useRefundRequests);
const mockedApprove = vi.mocked(useApproveRefundRequest);
const mockedResolve = vi.mocked(useResolveRefundRequest);

function request(overrides: Partial<RefundRequest> = {}): RefundRequest {
  return {
    id: 'rr-1',
    kind: 'abandoned_cart',
    status: 'pending',
    amountCents: 4250,
    reason: 'cart_abandoned',
    paymentIntentId: 'pi_123',
    checkoutSessionId: 'cs_123',
    createdAt: new Date().toISOString(),
    lastFailure: null,
    showId: 'show-1',
    cartId: 'cart-1',
    paymentLinkId: null,
    subscriptionId: null,
    ...overrides,
  };
}

function lookup(overrides: Partial<RefundNameLookup> = {}): RefundNameLookup {
  return {
    shows: new Map([['show-1', { name: 'Spring Trial', clubName: 'Club One' }]]),
    carts: new Map([['cart-1', 'Jane Smith']]),
    links: new Map([['link-1', ['Pat Lee']]]),
    ...overrides,
  };
}

function withData(data: RefundRequest[]) {
  mockedQuery.mockReturnValue({ data, isLoading: false, error: null } as unknown as ReturnType<
    typeof useRefundRequests
  >);
}

describe('RefundRequestsSection', () => {
  const mutateAsync = vi.fn();
  const resolveAsync = vi.fn();

  beforeEach(() => {
    names.current = lookup();
    mutateAsync.mockReset();
    resolveAsync.mockReset();
    mockedResolve.mockReturnValue({
      mutateAsync: resolveAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useResolveRefundRequest>);
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    mockedApprove.mockReturnValue({ mutateAsync, isPending: false } as unknown as ReturnType<
      typeof useApproveRefundRequest
    >);
  });

  it('renders nothing for a queue read and found empty: the block owns the one empty line', () => {
    withData([]);
    const { container } = render(<RefundRequestsSection />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows an honest error, never an empty queue, when the refund read fails', () => {
    mockedQuery.mockReturnValue({
      data: undefined,
      error: new Error('denied'),
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useRefundRequests>);
    render(<RefundRequestsSection />);
    expect(screen.getByText(/Couldn.t load refunds/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is waiting/)).not.toBeInTheDocument();
  });

  it('a duplicate subscription names the subscription and says to cancel it too (MYK9-2497)', () => {
    withData([
      request({
        kind: 'duplicate_subscription',
        reason: 'duplicate_subscription',
        showId: null,
        cartId: null,
        subscriptionId: 'sub_dup',
      }),
    ]);
    render(<RefundRequestsSection />);
    const row = screen.getByTestId('waiting-refund');
    expect(within(row).getByText('myK9 Premium, not a show entry')).toBeInTheDocument();
    expect(within(row).getByText('sub_dup')).toBeInTheDocument();
    expect(
      within(row).getByText(
        'Also cancel subscription sub_dup in the Stripe dashboard, with no prorated refund or credit, or it bills again at renewal. Approving the refund does not cancel it.'
      )
    ).toBeInTheDocument();
    expect(within(row).queryByText(/not on record/)).not.toBeInTheDocument();
  });

  it('no other kind shows a follow-up line', () => {
    withData([request()]);
    render(<RefundRequestsSection />);
    expect(screen.queryByText(/Also cancel subscription/)).not.toBeInTheDocument();
  });

  it('names the club, show, exhibitor and amount of a cart refund, with the reason in plain words', () => {
    withData([request()]);
    render(<RefundRequestsSection />);
    const row = screen.getByTestId('waiting-refund');
    expect(row).toHaveTextContent('Club One, Spring Trial');
    expect(row).toHaveTextContent('$42.50 back to the original payment method');
    expect(row).toHaveTextContent('Exhibitor: Jane Smith');
    expect(row).toHaveTextContent('Paid after the cart was abandoned, so no entries were made.');
    expect(row).not.toHaveTextContent('cart_abandoned');
    // The Stripe id stays only as a small secondary reference.
    expect(within(row).getByText('pi_123')).toHaveClass('font-mono');
  });

  it('names the exhibitor of a payment-link refund from its entries', () => {
    withData([
      request({
        kind: 'entry_payment_link',
        reason: 'full_make_whole',
        cartId: null,
        paymentLinkId: 'link-1',
      }),
    ]);
    render(<RefundRequestsSection />);
    const row = screen.getByTestId('waiting-refund');
    expect(row).toHaveTextContent('Exhibitor: Pat Lee');
    // Who the entries were for is never presented as who gets the money.
    expect(row).not.toHaveTextContent('to Pat Lee');
    expect(row).not.toHaveTextContent('full_make_whole');
    expect(row).toHaveTextContent(
      'None of the entries paid for could be accepted, so what they cost is owed back.'
    );
  });

  it('labels a payment link covering several exhibitors as Exhibitors', () => {
    names.current = lookup({ links: new Map([['link-1', ['Pat Lee', 'Sam Ng']]]) });
    withData([request({ kind: 'entry_payment_link', cartId: null, paymentLinkId: 'link-1' })]);
    render(<RefundRequestsSection />);
    expect(screen.getByTestId('waiting-refund')).toHaveTextContent('Exhibitors: Pat Lee, Sam Ng');
  });

  it('says plainly when the show, link or cart is gone, and still offers Approve', () => {
    withData([
      request({ id: 'a', showId: null, cartId: null }),
      request({
        id: 'b',
        kind: 'entry_payment_link',
        showId: 'show-deleted',
        cartId: null,
        paymentLinkId: 'link-deleted',
      }),
      request({ id: 'c', cartId: 'cart-deleted' }),
    ]);
    render(<RefundRequestsSection />);
    const rows = screen.getAllByTestId('waiting-refund');
    expect(rows[0]).toHaveTextContent(`${CLUB_GONE}, ${SHOW_GONE}`);
    expect(rows[0]).toHaveTextContent(`Exhibitor: ${EXHIBITOR_GONE}`);
    expect(rows[1]).toHaveTextContent(SHOW_GONE);
    expect(rows[1]).toHaveTextContent(`Exhibitor: ${EXHIBITOR_GONE}`);
    expect(rows[2]).toHaveTextContent('Club One, Spring Trial');
    expect(rows[2]).toHaveTextContent(`Exhibitor: ${EXHIBITOR_GONE}`);
    for (const row of rows) {
      expect(row).not.toHaveTextContent(/undefined|null/);
      expect(within(row).getByRole('button', { name: 'Approve refund' })).toBeInTheDocument();
    }
  });

  it('says a failed name lookup could not be read, and keeps the row and its Approve', () => {
    names.current = lookup({ shows: null, carts: null });
    withData([request()]);
    render(<RefundRequestsSection />);
    const row = screen.getByTestId('waiting-refund');
    expect(row).toHaveTextContent(SHOW_UNREADABLE);
    expect(row).toHaveTextContent(EXHIBITOR_UNREADABLE);
    expect(within(row).getByRole('button', { name: 'Approve refund' })).toBeInTheDocument();
  });

  it('lists the row with Approve while the names are still being read', () => {
    names.current = undefined;
    withData([request()]);
    render(<RefundRequestsSection />);
    const row = screen.getByTestId('waiting-refund');
    expect(row).toHaveTextContent('Looking up names');
    expect(within(row).getByRole('button', { name: 'Approve refund' })).toBeInTheDocument();
  });

  it('approves ONE refund only after the confirmation, never on the first click', async () => {
    mutateAsync.mockResolvedValue('refunded');
    withData([request()]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);

    expect(screen.getByText(/Paid after the cart was abandoned/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve refund' }));
    expect(mutateAsync).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('cannot be taken back');
    await user.click(screen.getByRole('button', { name: 'Refund $42.50' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith('rr-1'));
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Refunded $42.50 to the payer's card.")
    );
  });

  it('cancelling the confirmation refunds nothing', async () => {
    withData([request()]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);
    await user.click(screen.getByRole('button', { name: 'Approve refund' }));
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('surfaces a refused approval instead of claiming success', async () => {
    mutateAsync.mockRejectedValue(new Error(approvalErrorMessage('fulfilled')));
    withData([request()]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);
    await user.click(screen.getByRole('button', { name: 'Approve refund' }));
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Refund $42.50' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(approvalErrorMessage('fulfilled'))
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says a still-processing refund is submitted, not refunded (Codex P1, #2689)', async () => {
    mutateAsync.mockResolvedValue('pending');
    withData([request()]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);
    await user.click(screen.getByRole('button', { name: 'Approve refund' }));
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Refund $42.50' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Refund of $42.50 submitted. Stripe is still processing it; it leaves this list once it succeeds.'
      )
    );
  });

  it('shows a refund Stripe failed, with the reason, and offers Approve again', () => {
    withData([request({ status: 'failed', lastFailure: 'failed: expired_or_canceled_card' })]);
    render(<RefundRequestsSection />);
    expect(screen.getByText(/\(expired_or_canceled_card\)/)).toBeInTheDocument();
    expect(screen.getByText(/the customer was not paid/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve again' })).toBeInTheDocument();
  });

  it('charge already refunded at Stripe: never "not paid", Resolve is the only action (Codex round 9)', () => {
    withData([request({ status: 'failed', lastFailure: 'failed: charge_already_refunded' })]);
    render(<RefundRequestsSection />);
    expect(
      screen.getByText(
        'Stripe says this charge was already refunded. Check the payment in Stripe, then Resolve without refund.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/not paid/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve again' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resolve without refund' })).toBeInTheDocument();
  });

  it('another definitive rejection names the reason, says we made no refund, and keeps both actions', () => {
    withData([request({ status: 'failed', lastFailure: 'failed: amount_too_large' })]);
    render(<RefundRequestsSection />);
    expect(screen.getByText(/amount_too_large.*No refund was made by us/)).toBeInTheDocument();
    expect(screen.queryByText(/not paid/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resolve without refund' })).toBeInTheDocument();
  });

  it('labels a request waiting on Stripe as submitted, with Check status', () => {
    withData([request({ status: 'awaiting_stripe' })]);
    render(<RefundRequestsSection />);
    expect(
      screen.getByText('Approved. Stripe has not confirmed the refund yet; use Check status.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/with Stripe/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check status' })).toBeInTheDocument();
  });
});

describe('Resolve without refund (Codex round 6, #2689)', () => {
  const approveAsync = vi.fn();
  const resolveAsync = vi.fn();

  beforeEach(() => {
    names.current = lookup();
    approveAsync.mockReset();
    resolveAsync.mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    mockedApprove.mockReturnValue({
      mutateAsync: approveAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useApproveRefundRequest>);
    mockedResolve.mockReturnValue({
      mutateAsync: resolveAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useResolveRefundRequest>);
  });

  it('resolves only after the confirmation AND a note, and never approves', async () => {
    resolveAsync.mockResolvedValue(undefined);
    withData([request()]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);

    await user.click(screen.getByRole('button', { name: 'Resolve without refund' }));
    expect(resolveAsync).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('can never be approved for a refund');

    const confirm = within(dialog).getByRole('button', { name: 'Resolve without refund' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/How was the charge honored/), '  ');
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/How was the charge honored/), 'Paid by hand');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() =>
      expect(resolveAsync).toHaveBeenCalledWith({ requestId: 'rr-1', note: 'Paid by hand' })
    );
    expect(resolveAsync).toHaveBeenCalledTimes(1);
    expect(approveAsync).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Resolved without refund. The $42.50 will not be refunded.'
      )
    );
  });

  it('cancelling resolves nothing', async () => {
    withData([request()]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);
    await user.click(screen.getByRole('button', { name: 'Resolve without refund' }));
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(resolveAsync).not.toHaveBeenCalled();
  });

  it('surfaces a refused resolution and keeps the dialog open', async () => {
    resolveAsync.mockRejectedValue(new Error(resolutionErrorMessage('has_live_attempt')));
    withData([request({ status: 'failed', lastFailure: 'failed: x' })]);
    const user = userEvent.setup();
    render(<RefundRequestsSection />);
    await user.click(screen.getByRole('button', { name: 'Resolve without refund' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByLabelText(/How was the charge honored/), 'n');
    await user.click(within(dialog).getByRole('button', { name: 'Resolve without refund' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(resolutionErrorMessage('has_live_attempt'))
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('is offered beside Approve for pending and failed rows, never while Stripe holds a refund', () => {
    withData([
      request({ id: 'a' }),
      request({ id: 'b', status: 'failed', lastFailure: 'failed: x' }),
      request({ id: 'c', status: 'awaiting_stripe' }),
    ]);
    render(<RefundRequestsSection />);
    expect(screen.getAllByRole('button', { name: 'Resolve without refund' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Check status' })).toBeInTheDocument();
  });
});

describe('refundReasonText', () => {
  it('gives every reason the server writes plain words, and an unknown one no raw code', () => {
    for (const reason of KNOWN_REFUND_REASONS) {
      const text = refundReasonText({ reason, kind: 'abandoned_cart' });
      expect(text).not.toContain(reason);
      expect(text).toMatch(/\.$/);
    }
    expect(refundReasonText({ reason: 'some_new_code', kind: 'unfulfilled_charge' })).toBe(
      'Paid checkout that created no entries.'
    );
  });
});

describe('refundQueueState', () => {
  it('treats an idle cached read as a last check once the device is offline', () => {
    const idle = { data: [], error: null, fetchStatus: 'idle' };
    expect(refundQueueKnownEmpty(refundQueueState(idle, true))).toBe(true);
    const offline = refundQueueState(idle, false);
    expect(offline).toEqual({ kind: 'ready', requests: [], stale: 'offline' });
    expect(refundQueueKnownEmpty(offline)).toBe(false);
  });
});

describe('approvalErrorMessage', () => {
  it('maps every server code, and never says "nothing was refunded" when it cannot know', () => {
    expect(approvalErrorMessage('fulfilled')).toMatch(/fulfilled with entries/);
    expect(approvalErrorMessage('stripe_refund_canceled')).toMatch(
      /Stripe reports this refund was canceled/
    );
    expect(approvalErrorMessage(undefined)).not.toMatch(/Nothing was refunded/);
    expect(approvalErrorMessage('resolved_without_refund')).toMatch(/resolved without a refund/);
  });
});
