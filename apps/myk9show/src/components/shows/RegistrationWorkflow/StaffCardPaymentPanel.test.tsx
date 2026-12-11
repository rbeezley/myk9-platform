/**
 * MYK9-2931: the receipt's card panel is the one place that opens Stripe's card page for a staff
 * card entry. It starts on its own (the secretary's save press is the only press), checks the
 * entry form's balance every time, and offers a retry.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@/test/utils/testUtils';

const requestEntryPaymentLink = vi.hoisted(() => vi.fn());
const fetchDeskFormDueCents = vi.hoisted(() => vi.fn());
vi.mock('@/components/entries/management/requestEntryPaymentLink', () => ({
  requestEntryPaymentLink,
}));
vi.mock('@/features/registration/deskFormDue', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/registration/deskFormDue')>()),
  fetchDeskFormDueCents,
}));

import { StaffCardPaymentPanel } from './StaffCardPaymentPanel';

const created = [
  {
    dogId: 'dog-1',
    classId: 'class-1',
    outcome: 'created' as const,
    entryId: 'e-1',
    waitlistEntryId: null,
    feeCents: 2500,
    capacityOverride: false,
  },
];
const request = { formId: 'form-1', ownerId: 'owner-1', created };
const LINK = {
  ok: true,
  url: 'https://checkout.stripe.com/c/pay/cs_test_1',
  subtotalCents: 2500,
  platformFeeCents: 150,
  totalCents: 2650,
};

describe('StaffCardPaymentPanel', () => {
  const originalLocation = window.location;
  const assign = vi.fn();

  beforeEach(() => {
    requestEntryPaymentLink.mockReset();
    fetchDeskFormDueCents.mockReset();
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

  it("goes to Stripe's card page on its own, for exactly the created entries", async () => {
    fetchDeskFormDueCents.mockResolvedValue(2500);
    requestEntryPaymentLink.mockResolvedValue(LINK);

    render(<StaffCardPaymentPanel showId="show-1" request={request} />);

    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(LINK.url));
    expect(fetchDeskFormDueCents).toHaveBeenCalledWith('show-1', 'owner-1');
    const back = `${originalLocation.origin}/shows/show-1/entries`;
    expect(requestEntryPaymentLink).toHaveBeenCalledWith({
      entryIds: ['e-1'],
      successUrl: back,
      cancelUrl: back,
    });
    expect(requestEntryPaymentLink).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /opening the card page/i })).toBeDisabled();
  });

  it('never opens the page when the form already held money, and says what it owes', async () => {
    fetchDeskFormDueCents.mockResolvedValue(1000);

    render(<StaffCardPaymentPanel showId="show-1" request={request} />);

    expect(await screen.findByText(/already held money/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the entry form' })).toBeInTheDocument();
    expect(requestEntryPaymentLink).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /card page/i })).toBeNull();
  });

  it('offers a retry that checks the balance again when no link was made', async () => {
    fetchDeskFormDueCents.mockResolvedValue(2500);
    requestEntryPaymentLink.mockResolvedValueOnce({ ok: false, message: 'No link was made.' });
    const { user } = render(<StaffCardPaymentPanel showId="show-1" request={request} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('No link was made.');
    expect(assign).not.toHaveBeenCalled();

    requestEntryPaymentLink.mockResolvedValueOnce(LINK);
    await user.click(screen.getByRole('button', { name: /open the card page/i }));

    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(LINK.url));
    expect(fetchDeskFormDueCents).toHaveBeenCalledTimes(2);
  });

  it('shows nothing when nothing was created to pay for', async () => {
    const { container } = render(
      <StaffCardPaymentPanel showId="show-1" request={{ ...request, created: [] }} />
    );
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(requestEntryPaymentLink).not.toHaveBeenCalled();
  });

  it('offers the button again when Back from Stripe restores the page', async () => {
    fetchDeskFormDueCents.mockResolvedValue(2500);
    requestEntryPaymentLink.mockResolvedValue(LINK);
    render(<StaffCardPaymentPanel showId="show-1" request={request} />);
    await vi.waitFor(() => expect(assign).toHaveBeenCalled());

    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });

    expect(screen.getByRole('button', { name: /open the card page/i })).toBeEnabled();
  });

  it('never sends the tab to Stripe once she has left the receipt', async () => {
    fetchDeskFormDueCents.mockResolvedValue(2500);
    let resolveLink: (value: typeof LINK) => void = () => {};
    requestEntryPaymentLink.mockReturnValue(
      new Promise(resolve => {
        resolveLink = resolve;
      })
    );
    const { unmount } = render(<StaffCardPaymentPanel showId="show-1" request={request} />);
    await vi.waitFor(() => expect(requestEntryPaymentLink).toHaveBeenCalled());

    unmount();
    await act(async () => {
      resolveLink(LINK);
    });

    expect(assign).not.toHaveBeenCalled();
  });
});
