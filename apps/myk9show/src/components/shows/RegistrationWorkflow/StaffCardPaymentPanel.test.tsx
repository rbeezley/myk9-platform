/**
 * MYK9-2931: after a secretary saves an entry to be paid by card, she opens Stripe's card page
 * for exactly the entries that submission created, in a new tab so the receipt stays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';

const requestEntryPaymentLink = vi.hoisted(() => vi.fn());
vi.mock('@/components/entries/management/requestEntryPaymentLink', () => ({
  requestEntryPaymentLink,
}));

import { StaffCardPaymentPanel } from './StaffCardPaymentPanel';

describe('StaffCardPaymentPanel', () => {
  const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
  let openSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    requestEntryPaymentLink.mockReset();
    tab.location.href = '';
    tab.opener = {};
    tab.close.mockReset();
    openSpy = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  });

  afterEach(() => {
    openSpy.mockRestore();
  });

  it("opens Stripe's card page for exactly the created entries", async () => {
    requestEntryPaymentLink.mockResolvedValue({
      ok: true,
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
      subtotalCents: 2500,
      platformFeeCents: 150,
      totalCents: 2650,
    });
    const { user } = render(<StaffCardPaymentPanel showId="show-1" entryIds={['e-1', 'e-2']} />);

    await user.click(screen.getByRole('button', { name: /open the card page/i }));

    const back = `${window.location.origin}/shows/show-1/entries`;
    expect(requestEntryPaymentLink).toHaveBeenCalledWith({
      entryIds: ['e-1', 'e-2'],
      successUrl: back,
      cancelUrl: back,
    });
    expect(openSpy).toHaveBeenCalledWith('', '_blank');
    expect(tab.opener).toBeNull();
    expect(tab.location.href).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
  });

  it('closes the empty tab and says why when no link was made', async () => {
    requestEntryPaymentLink.mockResolvedValue({ ok: false, message: 'No link was made.' });
    const { user } = render(<StaffCardPaymentPanel showId="show-1" entryIds={['e-1']} />);

    await user.click(screen.getByRole('button', { name: /open the card page/i }));

    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe('');
    expect(screen.getByRole('alert')).toHaveTextContent('No link was made.');
  });

  it('offers nothing to press when the submission created no entries', () => {
    render(<StaffCardPaymentPanel showId="show-1" entryIds={[]} />);
    expect(screen.getByRole('button', { name: /open the card page/i })).toBeDisabled();
  });
});
