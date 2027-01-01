/**
 * MYK9-2682: a stale re-auth asks for the password BEFORE the refund call, and the button
 * never shows "Refunding…" while the prompt is up. The refund runs once after confirming,
 * never after cancelling.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { RefundEntryDialog } from '../RefundEntryDialog';
import { PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { supabase } from '@/lib/supabase';
import { supabase as sharedClient } from '@/services/database/supabaseClient';
import {
  registerStepUpHost,
  requestStepUp,
  resetStepUpStore,
  settleStepUp,
  useStepUpStore,
} from '@/features/step-up/stepUpStore';
import { STEP_UP_REQUIRED_CODE } from '@/features/step-up/stepUpFetch';
import { testJwt } from '@/features/step-up/stepUpTestTokens';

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

vi.mock('@/features/payments/useWithdrawalRefundSuggestion', () => ({
  useWithdrawalRefundSuggestion: () => ({
    data: {
      hasPolicy: true,
      refundCents: 5000,
      retainedCents: 0,
      requiresManual: false,
      reason: 'before_cutoff',
      policy: null,
    },
  }),
}));

const mockedInvoke = vi.mocked(supabase.functions.invoke);

const STALE = testJwt('u1', 14 * 86_400, 'stale');
const FRESH = testJwt('u1', 1, 'fresh');
const OTHER_ACCOUNT = testJwt('u2', 1, 'other');
const STEP_UP_COPY = 'No refund was issued. Confirm your identity to continue.';

const entry = {
  id: 'entry-1',
  moneyRootEntryId: 'entry-1',
  dogName: 'Rex',
  totalFee: 50,
  paymentMethod: 'online',
  paymentStatus: PaymentStatus.PAID_ONLINE,
  refundedAt: null,
} as unknown as EntryManagementEntry;

function holdSession(token: string) {
  vi.spyOn(sharedClient.auth, 'getSession').mockResolvedValue({
    data: { session: { access_token: token } },
    error: null,
  } as unknown as Awaited<ReturnType<typeof sharedClient.auth.getSession>>);
}

function renderDialog() {
  const onRefunded = vi.fn();
  render(
    <RefundEntryDialog open={true} onOpenChange={vi.fn()} entry={entry} onRefunded={onRefunded} />
  );
  return onRefunded;
}

const refundButton = () =>
  screen.getByRole('button', { name: /issue refund|confirming|refunding/i });

beforeEach(() => {
  vi.clearAllMocks();
  resetStepUpStore();
  registerStepUpHost(async () => ({ userId: 'u1', email: 'sec@example.com', hasPassword: true }));
});

afterEach(() => {
  resetStepUpStore();
  vi.restoreAllMocks();
});

describe('RefundEntryDialog step-up (MYK9-2682)', () => {
  it('asks for the password first, then runs the refund exactly once', async () => {
    holdSession(STALE);
    mockedInvoke.mockResolvedValue({
      data: { refund_id: 're_1', amount_cents: 5000 },
      error: null,
    });
    const onRefunded = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    // The prompt is up and nothing has been sent; the button does not claim to be refunding.
    await waitFor(() => expect(useStepUpStore.getState().account).not.toBeNull());
    expect(mockedInvoke).toHaveBeenCalledTimes(0);
    expect(refundButton()).toHaveTextContent('Confirming it is you…');
    expect(screen.queryByText('Refunding…')).not.toBeInTheDocument();

    // Another tab switches accounts right after the confirmation: the refund still goes out
    // as the account that confirmed, with exactly the token it confirmed with.
    holdSession(OTHER_ACCOUNT);
    act(() => settleStepUp(FRESH));

    await waitFor(() => expect(onRefunded).toHaveBeenCalledTimes(1));
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
    expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
      body: { entry_id: 'entry-1', amount_cents: undefined, notes: undefined },
      headers: { Authorization: `Bearer ${FRESH}` },
    });
  });

  it('inside the server five-minute window it does not ask again', async () => {
    const fourAndAHalfMinutes = testJwt('u1', 270, 'recent');
    holdSession(fourAndAHalfMinutes);
    mockedInvoke.mockResolvedValue({
      data: { refund_id: 're_1', amount_cents: 5000 },
      error: null,
    });
    const onRefunded = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    await waitFor(() => expect(onRefunded).toHaveBeenCalledTimes(1));
    expect(useStepUpStore.getState().promptId).toBe(0);
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
    expect(mockedInvoke).toHaveBeenCalledWith('stripe-refund-entry', {
      body: { entry_id: 'entry-1', amount_cents: undefined, notes: undefined },
      headers: { Authorization: `Bearer ${fourAndAHalfMinutes}` },
    });
  });

  it('a confirmation for a different account sends nothing', async () => {
    holdSession(STALE);
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));
    await waitFor(() => expect(useStepUpStore.getState().account).not.toBeNull());

    act(() => settleStepUp(OTHER_ACCOUNT));

    expect(await screen.findByText(STEP_UP_COPY)).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledTimes(0);
  });

  it('with no account to confirm it sends nothing (never as whoever signs in next)', async () => {
    vi.spyOn(sharedClient.auth, 'getSession').mockResolvedValue({
      data: { session: null },
      error: null,
    } as unknown as Awaited<ReturnType<typeof sharedClient.auth.getSession>>);
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));

    expect(await screen.findByText(STEP_UP_COPY)).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledTimes(0);
    expect(screen.getByRole('button', { name: 'Issue refund' })).toBeEnabled();
  });

  it('cancelling the prompt sends nothing and leaves the dialog usable', async () => {
    holdSession(STALE);
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));
    await waitFor(() => expect(useStepUpStore.getState().account).not.toBeNull());

    act(() => settleStepUp(null));

    expect(await screen.findByText(STEP_UP_COPY)).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledTimes(0);
    const button = screen.getByRole('button', { name: 'Issue refund' });
    expect(button).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('a refusal that still arrives (403 step_up_required) never shows Refunding… and clears', async () => {
    // The client thinks the session is fresh, so no prompt first; the server refuses anyway.
    holdSession(FRESH);
    let answer: (value: Awaited<ReturnType<typeof supabase.functions.invoke>>) => void = () => {};
    mockedInvoke.mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve;
        })
    );
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /issue refund/i }));
    await waitFor(() => expect(mockedInvoke).toHaveBeenCalledTimes(1));
    expect(refundButton()).toHaveTextContent('Refunding…');

    // stepUpFetch opens the prompt from inside the request.
    let prompt: Promise<string | null> = Promise.resolve(null);
    act(() => {
      prompt = requestStepUp(STALE);
    });
    await waitFor(() => expect(refundButton()).toHaveTextContent('Confirming it is you…'));

    // The secretary cancels; stepUpFetch hands back the refusal.
    act(() => settleStepUp(null));
    await prompt;
    await act(async () => {
      answer({
        data: null,
        error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
          context: new Response(JSON.stringify({ error: STEP_UP_REQUIRED_CODE }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
          }),
        }),
      } as unknown as Awaited<ReturnType<typeof supabase.functions.invoke>>);
    });

    expect(await screen.findByText(STEP_UP_COPY)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue refund' })).toBeEnabled();
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  });
});
