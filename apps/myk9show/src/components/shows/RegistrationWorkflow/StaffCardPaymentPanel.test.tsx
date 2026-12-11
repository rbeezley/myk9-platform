/**
 * MYK9-2931: the save press normally goes straight to Stripe's card page. When the link could not
 * be made, the receipt shows this panel so the secretary can try again, in this tab, for exactly
 * the entries that submission created.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@/test/utils/testUtils';

const requestEntryPaymentLink = vi.hoisted(() => vi.fn());
vi.mock('@/components/entries/management/requestEntryPaymentLink', () => ({
  requestEntryPaymentLink,
}));

import { StaffCardPaymentPanel } from './StaffCardPaymentPanel';

describe('StaffCardPaymentPanel', () => {
  const originalLocation = window.location;
  const assign = vi.fn();

  beforeEach(() => {
    requestEntryPaymentLink.mockReset();
    assign.mockReset();
    Object.defineProperty(window, 'location', {
      value: { origin: originalLocation.origin, assign },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    });
  });

  it("opens Stripe's card page in this tab for exactly the created entries", async () => {
    requestEntryPaymentLink.mockResolvedValue({
      ok: true,
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
      subtotalCents: 2500,
      platformFeeCents: 150,
      totalCents: 2650,
    });
    const { user } = render(<StaffCardPaymentPanel showId="show-1" entryIds={['e-1', 'e-2']} />);

    await user.click(screen.getByRole('button', { name: /open the card page/i }));

    const back = `${originalLocation.origin}/shows/show-1/entries`;
    expect(requestEntryPaymentLink).toHaveBeenCalledWith({
      entryIds: ['e-1', 'e-2'],
      successUrl: back,
      cancelUrl: back,
    });
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1');
  });

  it('stays and says why when no link was made', async () => {
    requestEntryPaymentLink.mockResolvedValue({ ok: false, message: 'No link was made.' });
    const { user } = render(<StaffCardPaymentPanel showId="show-1" entryIds={['e-1']} />);

    await user.click(screen.getByRole('button', { name: /open the card page/i }));

    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('No link was made.');
    expect(screen.getByRole('button', { name: /open the card page/i })).toBeEnabled();
  });

  it('releases the button when Back from Stripe restores the page', async () => {
    requestEntryPaymentLink.mockResolvedValue({
      ok: true,
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
      subtotalCents: 0,
      platformFeeCents: 0,
      totalCents: 0,
    });
    const { user } = render(<StaffCardPaymentPanel showId="show-1" entryIds={['e-1']} />);
    await user.click(screen.getByRole('button', { name: /open the card page/i }));
    expect(screen.getByRole('button', { name: /opening the card page/i })).toBeDisabled();

    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });

    expect(screen.getByRole('button', { name: /open the card page/i })).toBeEnabled();
  });
});
