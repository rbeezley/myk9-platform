/**
 * MYK9-639 round 4: the refund dialog posts the row that HOLDS the payment.
 *
 * Round 3 made the destination pass `isStripeRefundable` by rooting its money,
 * which is right — but the target was still resolved by a second lookup over
 * the card's OWN entry array, from which `buildMoneyAttribution` has already
 * removed the superseded source. The lookup therefore fell back to the
 * money-neutral row and `stripe-refund-entry` 422'd every time: round 2 hid a
 * control that should have existed, round 3 showed one that could not complete.
 *
 * The stamp the mapper puts on the row is now the only answer, and this drives
 * the REAL dialog to prove the id that reaches the edge function.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { holdStepUpSession } from '@/features/step-up/stepUpTestSession';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  suggestion: vi.fn(() => ({ data: null, isLoading: false })),
}));

// The dialog imports supabase from '@/lib/supabase'.
vi.mock('@/lib/supabase', () => ({
  // `auth` is stubbed too: the test renderer wraps in AuthProvider, which calls
  // getSession/onAuthStateChange on mount.
  supabase: {
    functions: { invoke: mocks.invoke },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
      }),
    }),
  },
}));

// The withdrawal-policy suggestion returns nothing, so the confirm button's
// enabled state depends only on the amount; the spy records which entry the
// dialog asked about.
vi.mock('@/features/payments/useWithdrawalRefundSuggestion', () => ({
  useWithdrawalRefundSuggestion: mocks.suggestion,
}));

import { RefundEntryDialog } from './RefundEntryDialog';
import { PaymentStatus } from '@/types/show-registration-types';

describe('RefundEntryDialog target (MYK9-639)', () => {
  // A signed-in secretary who confirmed a moment ago (MYK9-2682 asks otherwise).
  beforeEach(() => {
    holdStepUpSession();
    mocks.invoke.mockReset();
    mocks.suggestion.mockReset();
    mocks.suggestion.mockReturnValue({ data: null, isLoading: false });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the money root, not the run, for a moved-up dog', async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null });

    render(
      <RefundEntryDialog
        open
        onOpenChange={() => {}}
        entry={{
          id: 'destination',
          dogName: 'Acorn',
          totalFee: 35,
          moneyRootEntryId: 'source-moved',
          paymentMethod: 'online',
          paymentStatus: PaymentStatus.PAID_ONLINE,
          refundedAt: null,
        }}
        onRefunded={() => {}}
      />
    );

    // Partial mode with an explicit amount, so the button is enabled without
    // depending on a withdrawal-policy suggestion this test does not stub.
    await userEvent.click(await screen.findByRole('radio', { name: /partial amount/i }));
    await userEvent.type(screen.getByLabelText(/^amount/i), '10');

    const issue = screen.getByRole('button', { name: /issue refund/i });
    await waitFor(() => expect(issue).toBeEnabled());
    await userEvent.click(issue);

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    const [fnName, options] = mocks.invoke.mock.calls[0] as [
      string,
      { body: { entry_id: string } },
    ];
    expect(fnName).toBe('stripe-refund-entry');
    expect(options.body.entry_id).toBe('source-moved');
  });

  it('posts its own id for an entry that was never moved', async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null });

    render(
      <RefundEntryDialog
        open
        onOpenChange={() => {}}
        entry={{
          id: 'plain',
          dogName: 'Bella',
          totalFee: 35,
          moneyRootEntryId: 'plain',
          paymentMethod: 'online',
          paymentStatus: PaymentStatus.PAID_ONLINE,
          refundedAt: null,
        }}
        onRefunded={() => {}}
      />
    );

    // Partial mode with an explicit amount, so the button is enabled without
    // depending on a withdrawal-policy suggestion this test does not stub.
    await userEvent.click(await screen.findByRole('radio', { name: /partial amount/i }));
    await userEvent.type(screen.getByLabelText(/^amount/i), '10');

    const issue = screen.getByRole('button', { name: /issue refund/i });
    await waitFor(() => expect(issue).toBeEnabled());
    await userEvent.click(issue);

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    const [, options] = mocks.invoke.mock.calls[0] as [string, { body: { entry_id: string } }];
    expect(options.body.entry_id).toBe('plain');
  });

  // MYK9-2348: the policy is snapshotted on the row that holds the payment; the
  // moved-up destination's snapshot is NULL, so asking about it shows nothing.
  it('asks for the withdrawal policy suggestion on the money root for a moved-up dog', () => {
    render(
      <RefundEntryDialog
        open
        onOpenChange={() => {}}
        entry={{
          id: 'destination',
          dogName: 'Acorn',
          totalFee: 35,
          moneyRootEntryId: 'source-moved',
          paymentMethod: 'online',
          paymentStatus: PaymentStatus.PAID_ONLINE,
          refundedAt: null,
        }}
        onRefunded={() => {}}
      />
    );

    // MYK9-2441: the withdrawal is stamped on the destination, so it is named too.
    expect(mocks.suggestion).toHaveBeenCalledWith('source-moved', 3500, true, 'destination');
    expect(mocks.suggestion).not.toHaveBeenCalledWith('destination', 3500, true, 'destination');
  });

  // MYK9-2441: an accepted policy suggestion for a moved-up dog names the row that
  // was withdrawn, so the server judges the cutoff from the same withdrawn_at.
  const afterCutoff = {
    data: {
      hasPolicy: true,
      refundCents: 2500,
      retainedCents: 1000,
      requiresManual: false,
      reason: 'after_cutoff',
      policy: null,
    },
    isLoading: false,
  };

  async function acceptSuggestion(entry: { id: string; moneyRootEntryId: string }) {
    mocks.invoke.mockResolvedValue({ data: { amount_cents: 2500 }, error: null });
    mocks.suggestion.mockReturnValue(afterCutoff as never);
    render(
      <RefundEntryDialog
        open
        onOpenChange={() => {}}
        entry={{
          ...entry,
          dogName: 'Acorn',
          totalFee: 35,
          paymentMethod: 'online',
          paymentStatus: PaymentStatus.PAID_ONLINE,
          refundedAt: null,
        }}
        onRefunded={() => {}}
      />
    );
    expect((screen.getByLabelText(/^amount/i) as HTMLInputElement).value).toBe('25.00');
    const issue = screen.getByRole('button', { name: /issue refund/i });
    await waitFor(() => expect(issue).toBeEnabled());
    await userEvent.click(issue);
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    return (mocks.invoke.mock.calls.at(-1) as [string, { body: Record<string, unknown> }])[1].body;
  }

  it('sends the withdrawn row with the policy suggestion for a moved-up dog', async () => {
    const body = await acceptSuggestion({ id: 'destination', moneyRootEntryId: 'source-moved' });
    expect(body).toEqual({
      entry_id: 'source-moved',
      amount_cents: undefined,
      notes: undefined,
      use_policy_snapshot: true,
      withdrawn_entry_id: 'destination',
    });
  });

  it('sends no withdrawn row with the policy suggestion for a plain entry', async () => {
    const body = await acceptSuggestion({ id: 'plain', moneyRootEntryId: 'plain' });
    expect(body).toEqual({
      entry_id: 'plain',
      amount_cents: undefined,
      notes: undefined,
      use_policy_snapshot: true,
    });
  });
});
