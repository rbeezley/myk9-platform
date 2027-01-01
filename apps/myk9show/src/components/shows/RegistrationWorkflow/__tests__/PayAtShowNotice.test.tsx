import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, render, screen } from '@/test/utils/testUtils';
import { supabase } from '@/lib/supabase';
import { PaymentStatus, type PaymentMethod } from '@/types/show-registration-types';
import { PayAtShowNotice } from '../PayAtShowNotice';

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));

/** The entry form as the server left it: cents owed, desk dollars, card cents. */
function form(totalCents: number, paid = 0, refunded = 0, cardCents = 0) {
  maybeSingle.mockResolvedValue({
    data: {
      registration: {
        total_amount: totalCents,
        paid_amount: paid,
        refund_amount: refunded,
        card_covered_cents: cardCents,
      },
    },
    error: null,
  });
}

function renderNotice(
  paymentMethod: PaymentMethod,
  { totalFees = 60, paymentStatus = PaymentStatus.PENDING } = {}
) {
  const queryClient = createTestQueryClient();
  const view = render(
    <PayAtShowNotice
      entryId="entry-1"
      paymentMethod={paymentMethod}
      paymentStatus={paymentStatus}
      totalFees={totalFees}
      clubName="Prairie Dog Club"
    />,
    { queryClient }
  );
  return { ...view, queryClient };
}

beforeEach(() => {
  maybeSingle.mockReset();
  eq.mockClear();
  vi.restoreAllMocks();
  vi.spyOn(supabase, 'from').mockReturnValue({ select: () => ({ eq }) } as never);
});

// MYK9-3893: the confirmation email said to bring a check and the screen did not.
describe('PayAtShowNotice', () => {
  it('says to bring a check, how much and who to make it out to', async () => {
    form(6_000);
    renderNotice('check');

    expect(
      await screen.findByText('Pay at the show: $60.00 by check, payable to Prairie Dog Club.')
    ).toBeInTheDocument();
    expect(supabase.from).toHaveBeenCalledWith('entries');
    expect(eq).toHaveBeenCalledWith('id', 'entry-1');
  });

  it('says to bring cash in the exact amount', async () => {
    form(6_000);
    renderNotice('cash');

    expect(
      await screen.findByText('Pay at the show: $60.00 in cash, exact amount.')
    ).toBeInTheDocument();
  });

  it('asks only for what the form still owes when it already holds money', async () => {
    form(6_000, 10, 0, 1_500);
    renderNotice('check');

    expect(
      await screen.findByText('Pay at the show: $35.00 by check, payable to Prairie Dog Club.')
    ).toBeInTheDocument();
    expect(screen.getByText('That is what your entry form still owes.')).toBeInTheDocument();
  });

  it('says nothing when the form owes nothing', async () => {
    form(6_000, 0, 0, 6_000);
    const { queryClient } = renderNotice('check');

    // The answer has to have arrived, or silence proves nothing: it is silent while loading too.
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(['entry-form-due-cents', 'entry-1'])).toBe(0)
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('names no amount when the form cannot be read', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'offline' } });
    renderNotice('check');

    expect(
      await screen.findByText('Pay at the show: check payable to Prairie Dog Club.')
    ).toBeInTheDocument();
  });

  it.each([
    ['card', 'credit_card', {}],
    ['free', 'waived', {}],
    ['money the secretary already received', 'secretary_paid', {}],
    ['a paid entry', 'check', { paymentStatus: PaymentStatus.PAID_ONLINE }],
    ['a total of nothing', 'check', { totalFees: 0 }],
  ] as const)('says nothing for %s', (_case, method, options) => {
    renderNotice(method, options);

    expect(screen.queryByText(/pay at the show/i)).not.toBeInTheDocument();
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
