import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { RefundEntryDialog } from '../RefundEntryDialog';
import { isStripeRefundable } from '../refundEligibility';
import { PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { bearerHeaders, holdStepUpSession } from '@/features/step-up/stepUpTestSession';

vi.mock('@/lib/supabase', async importOriginal => {
  const original = await importOriginal<typeof import('@/lib/supabase')>();
  return {
    ...original,
    supabase: Object.assign(
      Object.create(Object.getPrototypeOf(original.supabase)),
      original.supabase,
      {
        functions: { invoke: vi.fn() },
      }
    ),
  };
});

const suggestionMock = vi.hoisted(() => vi.fn());
vi.mock('@/features/payments/useWithdrawalRefundSuggestion', () => ({
  useWithdrawalRefundSuggestion: () => suggestionMock(),
}));

const payoutMock = vi.hoisted(() => ({ status: vi.fn() }));
vi.mock('@/services/database/club-settled-refunds', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/club-settled-refunds')>()),
  getShowPayoutStatus: (...args: unknown[]) => payoutMock.status(...args),
  listClubSettledRefunds: vi.fn().mockResolvedValue([]),
}));

const mockedInvoke = vi.mocked(supabase.functions.invoke);

const entry = {
  id: 'entry-1',
  showId: 'show-1',
  dogName: 'Rex',
  totalFee: 50,
  paymentStatus: PaymentStatus.PAID_ONLINE,
  paymentMethod: 'online',
  refundedAt: null,
} as unknown as EntryManagementEntry;

function renderDialog(onRefunded = vi.fn()) {
  render(
    <RefundEntryDialog open={true} onOpenChange={vi.fn()} entry={entry} onRefunded={onRefunded} />
  );
  return onRefunded;
}

beforeEach(() => {
  vi.clearAllMocks();
  payoutMock.status.mockResolvedValue(null);
  // Default: the policy lookup has completed and the entry is eligible for a
  // normal full refund. Missing/error states are covered explicitly below.
  suggestionMock.mockReturnValue({
    data: {
      hasPolicy: true,
      refundCents: 5000,
      retainedCents: 0,
      requiresManual: false,
      reason: 'before_cutoff',
      policy: null,
    },
  });
  // A signed-in secretary who confirmed a moment ago: no password prompt.
  holdStepUpSession();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RefundEntryDialog', () => {
  it('full refund leaves the exact fee amount server-authoritative', async () => {
    mockedInvoke.mockResolvedValue({
      data: { refund_id: 're_1', amount_cents: 5000 },
      error: null,
    });
    const onRefunded = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
        body: { entry_id: 'entry-1', amount_cents: undefined, notes: undefined },
        ...bearerHeaders(),
      });
    });
    expect(onRefunded).toHaveBeenCalled();
  });

  it('partial refund sends the exact cents amount', async () => {
    mockedInvoke.mockResolvedValue({
      data: { refund_id: 're_1', amount_cents: 2050 },
      error: null,
    });
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: /partial amount/i }));
    await user.type(screen.getByLabelText(/amount \(max/i), '20.50');
    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
        body: { entry_id: 'entry-1', amount_cents: 2050, notes: undefined },
        ...bearerHeaders(),
      });
    });
  });

  it('caps the partial amount client-side before any network call', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: /partial amount/i }));
    await user.type(screen.getByLabelText(/amount \(max/i), '60');
    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    expect(await screen.findByText(/can.t exceed the entry fee/i)).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  // MYK9-2303: this pinned the refusal wording from MYK9-2302 (#4266), "the club's to
  // pay the exhibitor directly", which was a dead end. The club form in the same dialog is
  // now the answer, and its first line says it.
  it('switches to the club form when the server refuses because the payout was sent', async () => {
    mockedInvoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: new Response(JSON.stringify({ error: 'payout_already_sent' }), { status: 422 }),
      }),
    });
    const onRefunded = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    expect(await screen.findByText('Refunded by the club')).toBeInTheDocument();
    expect(screen.getByText(/so no card refund is issued/i)).toBeInTheDocument();
    expect(onRefunded).not.toHaveBeenCalled();
  });

  it('maps other server validation codes to actionable language', async () => {
    mockedInvoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: new Response(JSON.stringify({ error: 'payout_in_progress' }), { status: 422 }),
      }),
    });
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    expect(await screen.findByText(/payout to the club is in flight/i)).toBeInTheDocument();
  });

  // MYK9-1824: the server can fail after Stripe accepted the refund, so an unknown
  // answer must not claim nothing happened, and never shows the server's text.
  it('shows the fixed unconfirmed sentence, not the raw text, for an unknown server answer', async () => {
    const logSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const invokeError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: new Response(
        JSON.stringify({ error: 'Refund issued but recording it failed — contact support' }),
        { status: 500 }
      ),
    });
    mockedInvoke.mockResolvedValue({ data: null, error: invokeError });
    const onRefunded = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    expect(
      await screen.findByText(
        'We could not confirm the refund. It may already have gone through. Try again: it will not refund the exhibitor twice.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/non-2xx|recording it failed/i)).not.toBeInTheDocument();
    expect(logSpy).toHaveBeenCalledWith(
      'Entry refund failed',
      'secretary',
      { code: 'Refund issued but recording it failed — contact support' },
      invokeError
    );
    expect(onRefunded).not.toHaveBeenCalled();
  });

  it('shows the fixed unconfirmed sentence, not the raw text, when the call throws', async () => {
    const logSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const thrown = new TypeError('Failed to fetch');
    mockedInvoke.mockRejectedValue(thrown);
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    expect(await screen.findByText(/we could not confirm the refund/i)).toBeInTheDocument();
    expect(screen.queryByText(/failed to fetch/i)).not.toBeInTheDocument();
    expect(logSpy).toHaveBeenCalledWith('Entry refund failed', 'secretary', {}, thrown);
  });

  it('states the one-refund-per-entry rule up front', () => {
    renderDialog();
    expect(screen.getByText(/refunds can only be issued once per entry/i)).toBeInTheDocument();
  });
});

describe('RefundEntryDialog — withdrawal policy pre-fill', () => {
  it('executes the accepted after-cutoff suggestion from the server snapshot', async () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: true,
        refundCents: 4000, // $50 fee − $10 retained
        retainedCents: 1000,
        requiresManual: false,
        reason: 'after_cutoff',
        policy: null,
      },
    });
    mockedInvoke.mockResolvedValue({ data: { amount_cents: 4000 }, error: null });
    renderDialog();
    const user = userEvent.setup();

    // Partial mode is pre-selected with the suggested amount filled in.
    expect(await screen.findByText(/\$10\.00 is retained/i)).toBeInTheDocument();
    expect((screen.getByLabelText(/amount \(max/i) as HTMLInputElement).value).toBe('40.00');

    // Submitting as-is asks the server to resolve the entry's stored snapshot.
    await user.click(screen.getByRole('button', { name: /issue refund/i }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
        body: {
          entry_id: 'entry-1',
          amount_cents: undefined,
          notes: undefined,
          use_policy_snapshot: true,
        },
        ...bearerHeaders(),
      });
    });
  });

  it('sends an explicit amount when the secretary overrides the snapshot suggestion', async () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: true,
        refundCents: 4000,
        retainedCents: 1000,
        requiresManual: false,
        reason: 'after_cutoff',
        policy: null,
      },
    });
    mockedInvoke.mockResolvedValue({ data: { amount_cents: 4500 }, error: null });
    renderDialog();
    const user = userEvent.setup();

    const amountInput = (await screen.findByLabelText(/amount \(max/i)) as HTMLInputElement;
    await user.clear(amountInput);
    await user.type(amountInput, '45.00');
    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
        body: { entry_id: 'entry-1', amount_cents: 4500, notes: undefined },
        ...bearerHeaders(),
      });
    });
  });

  it('keeps full refund for a before-cutoff snapshot and shows the window message', () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: true,
        refundCents: 5000,
        retainedCents: 0,
        requiresManual: false,
        reason: 'before_cutoff',
        policy: null,
      },
    });
    renderDialog();
    expect(screen.getByText(/within the full-refund window/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /full refund/i })).toBeChecked();
  });

  it('requires an explicit partial amount for a prose-only/unset policy', () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: true,
        refundCents: 5000,
        retainedCents: 0,
        requiresManual: true,
        reason: 'no_cutoff',
        policy: null,
      },
    });
    renderDialog();
    expect(screen.getByText(/needs your judgment/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /partial amount/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /issue refund/i })).toBeDisabled();
  });

  it('says in one line why Issue refund is off on Full refund with no recorded policy (MYK9-2683)', async () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: false,
        refundCents: 5000,
        retainedCents: 0,
        requiresManual: true,
        reason: 'no_policy',
        policy: null,
      },
    });
    renderDialog();
    const user = userEvent.setup();
    const reason =
      'Full refund needs a withdrawal policy recorded at payment, and none was. Choose Partial amount and enter the amount.';
    // On Partial amount the button is off for the empty amount, which the field already shows.
    expect(screen.queryByText(reason)).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /full refund/i }));

    const issue = screen.getByRole('button', { name: /issue refund/i });
    expect(issue).toBeDisabled();
    expect(issue).toHaveAccessibleDescription(reason);
  });

  it('shows no reason line when Full refund is allowed', () => {
    renderDialog();
    expect(screen.getByRole('radio', { name: /full refund/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /issue refund/i })).toBeEnabled();
    expect(screen.queryByText(/Full refund needs/)).not.toBeInTheDocument();
  });

  it('allows an explicit partial refund when the policy lookup fails closed', async () => {
    suggestionMock.mockReturnValue({
      data: undefined,
      error: new Error('policy lookup failed'),
    });
    mockedInvoke.mockResolvedValue({ data: { amount_cents: 2500 }, error: null });
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: /partial amount/i }));
    await user.type(screen.getByLabelText(/amount \(max/i), '25.00');
    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
        body: { entry_id: 'entry-1', amount_cents: 2500, notes: undefined },
        ...bearerHeaders(),
      });
    });
  });

  it('issues an explicitly entered amount during manual review without trusting the snapshot amount', async () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: true,
        refundCents: 5000,
        retainedCents: 0,
        requiresManual: true,
        reason: 'manual_review',
        policy: null,
      },
    });
    mockedInvoke.mockResolvedValue({ data: { amount_cents: 5000 }, error: null });
    renderDialog();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/amount \(max/i), '25.00');
    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
        body: {
          entry_id: 'entry-1',
          amount_cents: 2500,
          notes: undefined,
        },
        ...bearerHeaders(),
      });
    });
  });

  it('requires an explicit amount for a structured manual-review policy', () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: true,
        refundCents: 5000,
        retainedCents: 0,
        requiresManual: true,
        reason: 'manual_review',
        policy: { cutoffDate: null, retentionType: 'flat', retentionValue: 0, notes: null },
      },
    });
    renderDialog();

    expect(screen.getByRole('radio', { name: /partial amount/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /issue refund/i })).toBeDisabled();
  });

  it('shows no policy message when the entry has no snapshot', () => {
    suggestionMock.mockReturnValue({
      data: {
        hasPolicy: false,
        refundCents: 5000,
        retainedCents: 0,
        requiresManual: true,
        reason: 'no_policy',
        policy: null,
      },
    });
    renderDialog();
    expect(screen.getByText(/needs your judgment/i)).toBeInTheDocument();
  });
});

describe('isStripeRefundable', () => {
  it('requires online payment method, paid-online status, and no prior refund', () => {
    expect(isStripeRefundable(entry)).toBe(true);
    expect(isStripeRefundable({ ...entry, paymentMethod: 'cash' })).toBe(false);
    expect(isStripeRefundable({ ...entry, paymentMethod: null })).toBe(false);
    expect(isStripeRefundable({ ...entry, paymentStatus: PaymentStatus.REFUNDED })).toBe(false);
    expect(isStripeRefundable({ ...entry, refundedAt: '2026-06-09T00:00:00Z' })).toBe(false);
  });
});
