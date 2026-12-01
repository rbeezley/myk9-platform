import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { RequestPaymentDialog } from '../RequestPaymentDialog';
import { isPaymentRequestable } from '../paymentRequestEligibility';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { fromAny } from '@total-typescript/shoehorn';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';

vi.mock('@/lib/supabase', async importOriginal => {
  const original = await importOriginal<typeof import('@/lib/supabase')>();
  return {
    ...original,
    supabase: Object.assign(
      Object.create(Object.getPrototypeOf(original.supabase)),
      original.supabase,
      { functions: { invoke: vi.fn() } }
    ),
  };
});

const mockedInvoke = vi.mocked(supabase.functions.invoke);

const entry = {
  id: 'entry-1',
  dogName: 'Rex',
  totalFee: 30,
  showId: 'show-1',
} as unknown as EntryManagementEntry;

const movedEntry = {
  ...entry,
  moneyRootEntryId: 'source-1',
} as unknown as EntryManagementEntry;

function renderDialog(onRequested = vi.fn()) {
  render(
    <RequestPaymentDialog
      open={true}
      onOpenChange={vi.fn()}
      entry={entry}
      onRequested={onRequested}
    />
  );
  return onRequested;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const LINK_FAILED = 'We could not make the payment link. No one was charged. Try again.';

describe('RequestPaymentDialog', () => {
  it('generates a link for the entry and shows the fee-on-top breakdown', async () => {
    mockedInvoke.mockResolvedValue({
      data: {
        url: 'https://checkout.stripe.com/c/pay/cs_test_123',
        session_id: 'cs_test_123',
        subtotal_cents: 3000,
        platform_fee_cents: 210,
        total_cents: 3210,
      },
      error: null,
    });

    const onRequested = renderDialog();
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-payment-link', {
        body: {
          entry_ids: ['entry-1'],
          success_url: expect.stringContaining('/shows/show-1'),
          cancel_url: expect.stringContaining('/shows/show-1'),
        },
      });
    });

    // exact breakdown disclosed (no surprise: $30 entry + $2.10 fee = $32.10)
    expect(await screen.findByText('$30.00')).toBeInTheDocument();
    expect(screen.getByText('$2.10')).toBeInTheDocument();
    expect(screen.getByText('$32.10')).toBeInTheDocument();
    expect(
      screen.getByDisplayValue('https://checkout.stripe.com/c/pay/cs_test_123')
    ).toBeInTheDocument();
    expect(onRequested).toHaveBeenCalled();
  });

  it('surfaces the server error message and does not show a link', async () => {
    mockedInvoke.mockResolvedValue({
      data: null,
      error: {
        message: 'non-2xx',
        // The exact sentence stripe-payment-link sends (MYK9-1824: only known answers show).
        context: {
          json: async () => ({
            error: "This club's payment account is not set up to receive online entry fees.",
          }),
        },
      } as unknown as Error,
    });

    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));

    expect(await screen.findByText(/bank account is not set up/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/payment link/i)).not.toBeInTheDocument();
  });

  it('MYK9-2451: tells the secretary to wait when another payment task holds the show', async () => {
    mockedInvoke.mockResolvedValue({
      data: null,
      error: {
        message: 'non-2xx',
        context: {
          json: async () => ({
            error: 'Another payment task for this show is running. Try again in a moment.',
          }),
        },
      } as unknown as Error,
    });
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));
    expect(
      await screen.findByText(/someone else is working on payments for this show right now/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(LINK_FAILED)).toBeNull();
  });

  // MYK9-1824: the function's catch-all returns Stripe's own text; it never reaches the screen.
  it('MYK9-1976: shows the over-long refund policy refusal in the server’s words', async () => {
    const tooLong =
      'The refund policy is too long for the payment page. Shorten the policy notes or the policy text on the Withdrawal policy card, then try again.';
    mockedInvoke.mockResolvedValue({
      data: null,
      error: {
        message: 'non-2xx',
        context: { json: async () => ({ error: tooLong }) },
      } as unknown as Error,
    });
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));
    expect(await screen.findByText(tooLong)).toBeInTheDocument();
    expect(screen.queryByText(LINK_FAILED)).toBeNull();
  });

  it('shows the fixed sentence, not the raw text, for an unknown server answer', async () => {
    const logSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const invokeError = {
      message: 'Edge Function returned a non-2xx status code',
      context: { json: async () => ({ error: 'Invalid API Key provided: sk_test_123' }) },
    } as unknown as Error;
    mockedInvoke.mockResolvedValue({ data: null, error: invokeError });

    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));

    expect(await screen.findByText(LINK_FAILED)).toBeInTheDocument();
    expect(screen.queryByText(/api key|non-2xx/i)).not.toBeInTheDocument();
    expect(logSpy).toHaveBeenCalledWith(
      'Payment link failed',
      'secretary',
      { serverMessage: 'Invalid API Key provided: sk_test_123' },
      invokeError
    );
  });

  it('shows the fixed sentence, not the raw text, when the call throws', async () => {
    const logSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const thrown = new TypeError('Failed to fetch');
    mockedInvoke.mockRejectedValue(thrown);

    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));

    expect(await screen.findByText(LINK_FAILED)).toBeInTheDocument();
    expect(screen.queryByText(/failed to fetch/i)).not.toBeInTheDocument();
    expect(logSpy).toHaveBeenCalledWith('Payment link failed', 'secretary', {}, thrown);
  });

  it('requests payment against the money root for a moved-up entry', async () => {
    mockedInvoke.mockResolvedValue({
      data: {
        url: 'https://checkout.stripe.com/c/pay/cs_test_moved',
        subtotal_cents: 3500,
        platform_fee_cents: 245,
        total_cents: 3745,
      },
      error: null,
    });

    render(<RequestPaymentDialog open={true} onOpenChange={vi.fn()} entry={movedEntry} />);
    await userEvent.click(screen.getByRole('button', { name: /generate link/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-payment-link', {
        body: expect.objectContaining({ entry_ids: ['source-1'] }),
      });
    });
  });
});

describe('isPaymentRequestable', () => {
  const active = {
    paymentStatus: PaymentStatus.PENDING,
    comped: false,
    entryStatus: EntryStatus.ACCEPTED,
  };

  it('is true for a pending, active (unpaid) entry', () => {
    expect(isPaymentRequestable(active)).toBe(true);
  });

  it('is false once paid, and false for a comped entry', () => {
    expect(isPaymentRequestable({ ...active, paymentStatus: PaymentStatus.PAID_ONLINE })).toBe(
      false
    );
    expect(isPaymentRequestable({ ...active, paymentStatus: PaymentStatus.PAID_BY_CHECK })).toBe(
      false
    );
    expect(isPaymentRequestable({ ...active, comped: true })).toBe(false);
  });

  it('is false for a withdrawn / scratched / rejected entry even if still payment-pending (F1)', () => {
    expect(isPaymentRequestable({ ...active, entryStatus: EntryStatus.CANCELLED })).toBe(false);
    expect(isPaymentRequestable({ ...active, entryStatus: EntryStatus.SCRATCHED })).toBe(false);
    expect(isPaymentRequestable({ ...active, entryStatus: EntryStatus.REJECTED })).toBe(false);
  });

  it('matches the server inactive list for database-only lifecycle states', () => {
    const inactiveStatuses = fromAny<Array<EntryManagementEntry['entryStatus']>, unknown>([
      'absent',
      'promotion-expired',
      'cancelled',
    ]);

    for (const entryStatus of inactiveStatuses) {
      expect(isPaymentRequestable({ ...active, entryStatus })).toBe(false);
    }
  });
});
