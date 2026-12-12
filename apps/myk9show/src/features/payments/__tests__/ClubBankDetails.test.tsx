import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { supabase } from '@/lib/supabase';
import { ClubBankDetails } from '../ClubBankDetails';
import { mapClubBankError } from '../clubBank';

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

const invoke = vi.mocked(supabase.functions.invoke);

/** supabase-js carries a non-2xx body in FunctionsHttpError.context. */
function edgeError(body: Record<string, unknown>) {
  const response = new Response(JSON.stringify(body), {
    status: 500,
    headers: { 'content-type': 'application/json' },
  });
  return { data: null, error: Object.assign(new Error('non-2xx'), { context: response }) };
}

function answer(
  details: unknown,
  change: unknown = { data: { url: 'https://connect.stripe.com/express/abc' }, error: null }
) {
  invoke.mockImplementation(async (_name, options) => {
    const action = (options?.body as { action?: string } | undefined)?.action;
    return (action === 'change' ? change : details) as never;
  });
}

beforeEach(() => {
  invoke.mockReset();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, assign: vi.fn() },
  });
});

describe('ClubBankDetails (MYK9-1984)', () => {
  it('reads the bank name, the last four and the Stripe sign-in email', async () => {
    answer({
      data: {
        destination: { kind: 'bank', name: 'STRIPE TEST BANK', last4: '6789' },
        sign_in_email: 'treasurer@club.org',
      },
      error: null,
    });
    render(<ClubBankDetails clubId="club-1" />);

    expect(await screen.findByText('STRIPE TEST BANK ending in 6789')).toBeInTheDocument();
    expect(screen.getByText('treasurer@club.org')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('stripe-connect-bank', {
      body: { club_id: 'club-1', action: 'details' },
    });
  });

  it('names a debit card by its brand', async () => {
    answer({
      data: { destination: { kind: 'card', name: 'Visa', last4: '4242' }, sign_in_email: null },
      error: null,
    });
    render(<ClubBankDetails clubId="club-1" />);
    expect(await screen.findByText('Visa debit card ending in 4242')).toBeInTheDocument();
    expect(screen.queryByText(/or to the email above/)).not.toBeInTheDocument();
  });

  it('Change bank account asks the function for the dashboard link, then opens it', async () => {
    answer({ data: { destination: null, sign_in_email: null }, error: null });
    render(<ClubBankDetails clubId="club-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Change bank account' }));

    await waitFor(() =>
      expect(window.location.assign).toHaveBeenCalledWith('https://connect.stripe.com/express/abc')
    );
    expect(invoke).toHaveBeenCalledWith('stripe-connect-bank', {
      body: { club_id: 'club-1', action: 'change' },
    });
  });

  it('a refused change says why in plain words, and the button works again', async () => {
    answer(
      { data: { destination: null, sign_in_email: null }, error: null },
      edgeError({ error: 'stripe_account_unavailable' })
    );
    render(<ClubBankDetails clubId="club-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Change bank account' }));

    expect(await screen.findByText(/Stripe won’t open your club’s account/)).toBeInTheDocument();
    expect(window.location.assign).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Change bank account' })).toBeEnabled();
  });

  it('a failed read still offers the change, with a retry', async () => {
    answer(edgeError({ error: 'stripe_unavailable' }));
    render(<ClubBankDetails clubId="club-1" />);

    expect(
      await screen.findByText(/Couldn't load your bank details from Stripe/, {}, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change bank account' })).toBeInTheDocument();
  });

  it('back from Stripe (page restored from cache) offers the button again and rereads the bank', async () => {
    answer({ data: { destination: null, sign_in_email: null }, error: null });
    render(<ClubBankDetails clubId="club-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Change bank account' }));
    expect(await screen.findByRole('button', { name: 'Opening Stripe' })).toBeDisabled();
    const detailsCalls = () =>
      invoke.mock.calls.filter(([, o]) => (o?.body as { action?: string }).action === 'details')
        .length;
    const before = detailsCalls();

    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

    expect(await screen.findByRole('button', { name: 'Change bank account' })).toBeEnabled();
    await waitFor(() => expect(detailsCalls()).toBeGreaterThan(before));
  });

  it('never shows raw Stripe text', () => {
    expect(mapClubBankError('No such account: acct_123')).toBe(
      "We couldn't reach Stripe just now. Please try again in a moment."
    );
    expect(mapClubBankError(undefined)).toMatch(/couldn't reach Stripe/);
  });
});
