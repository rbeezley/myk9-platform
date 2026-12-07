/**
 * CartSummary — entries-closed gating (exhibitor-ux-remediation cart-integrity).
 *
 * The audit found a cart holding an entry for a show whose entries had closed
 * weeks earlier, with a live "Pay and confirm" button still enabled. The cart
 * already joins `show.entry_close_date` — it was just never checked.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { CartSummary } from './CartSummary';

const FAR_FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString();

function mockCart(
  overrides: Partial<{
    entry_close_date: string;
    entry_close_time: string;
    trials: { id: string; date: string | null; timezone: string | null }[];
  }> = {}
) {
  return {
    id: 'cart-1',
    exhibitor_id: 'ex-1',
    show_id: 'show-1',
    status: 'active',
    expires_at: FAR_FUTURE,
    show: {
      id: 'show-1',
      name: 'Heartland Scent Work Classic',
      start_date: '2026-08-01',
      entry_close_date: '2026-06-30',
      ...overrides,
    },
  };
}

const storeState = { cart: mockCart() as unknown, itemCount: 1, pendingCartWrites: 0 };

vi.mock('@/store/cartStore', () => ({
  useCartStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      cart: storeState.cart,
      getTotalEntryFees: () => 3000,
      getItemCount: () => storeState.itemCount,
      pendingCartWrites: storeState.pendingCartWrites,
      extendExpiration: vi.fn().mockResolvedValue(true),
    }),
}));

describe('CartSummary — entries-closed gating', () => {
  it('keeps Continue Shopping at the 44px touch-target floor', () => {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    storeState.cart = mockCart({ entry_close_date: future.toISOString().slice(0, 10) });
    render(<CartSummary onCheckout={() => {}} />);

    expect(screen.getByRole('button', { name: /continue shopping/i })).toHaveClass('min-h-11');
  });

  it('disables checkout and explains when the show has closed entries', () => {
    storeState.cart = mockCart({ entry_close_date: '2026-06-30' });
    render(<CartSummary onCheckout={() => {}} />);

    expect(screen.getByText('Entries are closed for this show')).toBeInTheDocument();
    const payButton = screen.getByRole('button', { name: /entries closed. cannot pay online/i });
    expect(payButton).toBeDisabled();
    expect(screen.queryByRole('button', { name: /pay \$.* and confirm/i })).not.toBeInTheDocument();
  });

  it('allows checkout when entries are still open', () => {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    storeState.cart = mockCart({ entry_close_date: future.toISOString().slice(0, 10) });
    render(<CartSummary onCheckout={() => {}} />);

    expect(screen.queryByText('Entries are closed for this show')).not.toBeInTheDocument();
    const payButton = screen.getByRole('button', { name: /pay \$.* and confirm/i });
    expect(payButton).not.toBeDisabled();
  });

  // MYK9-2340 plan item 16: a line add or remove still saving means the list on
  // screen may not be the cart the server charges, so Pay waits for it.
  it('disables Pay while a cart line write is in flight, and re-enables it after', () => {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    storeState.cart = mockCart({ entry_close_date: future.toISOString().slice(0, 10) });
    storeState.pendingCartWrites = 1;
    const { rerender } = render(<CartSummary onCheckout={() => {}} />);
    expect(screen.getByRole('button', { name: /pay/i })).toBeDisabled();

    storeState.pendingCartWrites = 0;
    rerender(<CartSummary onCheckout={() => {}} />);
    expect(screen.getByRole('button', { name: /pay/i })).toBeEnabled();
  });

  it('lets the long pay label wrap instead of overflowing the button', () => {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    storeState.cart = mockCart({ entry_close_date: future.toISOString().slice(0, 10) });
    render(<CartSummary onCheckout={() => {}} />);

    // The pay label is the longest in the app and the order-summary column is
    // narrow, so it must wrap inside the button rather than run past its
    // rounded edge. twMerge has to drop the shared Button's own
    // `whitespace-nowrap` and fixed `h-11`; `min-h-11` keeps the 44px floor.
    const payButton = screen.getByRole('button', { name: /pay \$.* and confirm/i });
    expect(payButton.className).not.toContain('whitespace-nowrap');
    expect(payButton.className).toContain('whitespace-normal');
    // No fixed height may survive, or a wrapped second line overflows it.
    expect(payButton.className).not.toMatch(/(^|\s)h-\d/);
    // docs/INTENT.md: 44px floor, 48px preferred on tablet.
    expect(payButton.className).toContain('min-h-11');
    expect(payButton.className).toContain('sm:min-h-12');
  });

  // MYK9-2688: the gate is the show's closing moment in the first trial's zone. A 5:00 PM close
  // in Chicago (CDT) is 22:00Z, so 4:59 PM is open and 5:01 PM is closed.
  describe('closing moment in the show zone', () => {
    const cartClosingAtFive = () =>
      mockCart({
        entry_close_date: '2026-06-30',
        entry_close_time: '17:00',
        trials: [
          { id: 'trial-b', date: '2026-08-02', timezone: 'America/Denver' },
          { id: 'trial-a', date: '2026-08-01', timezone: 'America/Chicago' },
        ],
      });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('keeps checkout open at 4:59 PM', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-30T21:59:00Z'));
      storeState.cart = cartClosingAtFive();

      render(<CartSummary onCheckout={() => {}} />);

      expect(screen.queryByText('Entries are closed for this show')).not.toBeInTheDocument();
    });

    it('closes a mounted cart at the closing instant without a remount', () => {
      vi.useFakeTimers();
      // Mounted between minute ticks: a 60 s poll would not wake until 22:01:30Z.
      vi.setSystemTime(new Date('2026-06-30T21:59:30Z'));
      storeState.cart = cartClosingAtFive();

      render(<CartSummary onCheckout={() => {}} />);
      expect(screen.queryByText('Entries are closed for this show')).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(30 * 1000 + 500); // to 22:00:00.5Z, before the 22:01Z close
      });
      expect(screen.queryByText('Entries are closed for this show')).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(61 * 1000); // to 22:01:01.5Z: past the close, before a poll tick
      });
      expect(screen.getByText('Entries are closed for this show')).toBeInTheDocument();
    });

    it('closes checkout at 5:01 PM', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-30T22:01:00Z'));
      storeState.cart = cartClosingAtFive();

      render(<CartSummary onCheckout={() => {}} />);

      expect(screen.getByText('Entries are closed for this show')).toBeInTheDocument();
    });
  });

  // exhibitor-ux-remediation P1 (Codex review): a DATE-only close date must be
  // parsed as a local calendar date, not UTC-midnight — otherwise checkout is
  // wrongly disabled for the ENTIRE final entry day in timezones behind UTC.
  describe('close-date boundary (local calendar date, not UTC)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('keeps checkout OPEN during the final entry day itself', () => {
      // Local noon on the close date — entries are still open all day.
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 30, 12, 0, 0)); // 2026-06-30 12:00 local
      storeState.cart = mockCart({ entry_close_date: '2026-06-30' });

      render(<CartSummary onCheckout={() => {}} />);

      expect(screen.queryByText('Entries are closed for this show')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /pay \$.* and confirm/i })).not.toBeDisabled();
    });

    it('closes checkout once the day AFTER the close date begins', () => {
      vi.useFakeTimers();
      // 2026-07-01 00:01 in New York (the default zone with no trials), 04:01Z.
      vi.setSystemTime(new Date('2026-07-01T04:01:00Z'));
      storeState.cart = mockCart({ entry_close_date: '2026-06-30' });

      render(<CartSummary onCheckout={() => {}} />);

      expect(screen.getByText('Entries are closed for this show')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /entries closed. cannot pay online/i })
      ).toBeDisabled();
    });
  });
});
