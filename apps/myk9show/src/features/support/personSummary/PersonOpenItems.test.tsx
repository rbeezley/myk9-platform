import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { PersonOpenItems } from './PersonOpenItems';
import * as hooks from './usePersonOpenItems';
import type { SummaryCart } from './usePersonOpenItems';

vi.mock('./usePersonOpenItems', async importOriginal => {
  const actual = await importOriginal<typeof import('./usePersonOpenItems')>();
  return { ...actual, usePersonOpenItems: vi.fn() };
});

const result = (overrides: Record<string, unknown>) =>
  ({
    data: undefined,
    error: null,
    isPending: false,
    refetch: vi.fn(),
    ...overrides,
  }) as never;

const cart = (overrides: Partial<SummaryCart> = {}): SummaryCart => ({
  id: 'c1',
  showId: 's1',
  showName: 'Spring Scent',
  totalCents: 4500,
  itemCount: 2,
  expiresAt: '2099-01-01T00:00:00Z',
  checkoutStarted: false,
  updatedAt: '2026-12-20T00:00:00Z',
  ...overrides,
});

const ui = () => (
  <PersonOpenItems personId="p1" dogIds={['d1']} dogsError={null} onRetryDogs={vi.fn()} />
);

describe('PersonOpenItems (MYK9-2399)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists waitlist places with a link to the show waitlist, and unpaid carts', () => {
    vi.mocked(hooks.usePersonOpenItems).mockReturnValue(
      result({
        data: {
          hasAccount: true,
          waitlist: [
            {
              id: 'w1',
              status: 'waiting',
              position: 3,
              offerExpiresAt: null,
              className: 'Containers Novice A',
              trialDate: '2027-03-06',
              showId: 's1',
              showName: 'Spring Scent',
              dogName: 'Pepper',
            },
            {
              id: 'w2',
              status: 'offered',
              position: 1,
              offerExpiresAt: '2027-02-01T18:00:00Z',
              className: 'Interiors Novice A',
              trialDate: null,
              showId: null,
              showName: 'Unknown show',
              dogName: 'Juno',
            },
          ],
          carts: [cart()],
        },
      })
    );
    render(ui());
    expect(screen.getByText(/waiting, number 3/)).toBeInTheDocument();
    expect(screen.getByText(/offered a spot, answer by/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Open waitlist' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', expect.stringContaining('s1'));
    expect(screen.getByText(/\$45\.00/)).toBeInTheDocument();
    const cartLine = screen.getByText(
      (_, el) => el?.tagName === 'LI' && /2 entries/.test(el.textContent ?? '')
    );
    expect(cartLine.textContent).toMatch(/· not paid$/);
  });

  it('says the read failed instead of showing none', () => {
    vi.mocked(hooks.usePersonOpenItems).mockReturnValue(result({ error: new Error('boom') }));
    render(ui());
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(screen.queryByText('Not waiting on any class.')).not.toBeInTheDocument();
    expect(screen.queryByText('No unpaid carts.')).not.toBeInTheDocument();
  });

  it('still lists waitlist places for a person with no sign-in account', () => {
    vi.mocked(hooks.usePersonOpenItems).mockReturnValue(
      result({ data: { hasAccount: false, waitlist: [], carts: [] } })
    );
    render(ui());
    expect(screen.getByText('Not waiting on any class.')).toBeInTheDocument();
    expect(screen.getByText('No sign-in account, so no carts.')).toBeInTheDocument();
  });

  it('shows the dog list failure and retries the dog list, not "none"', () => {
    vi.mocked(hooks.usePersonOpenItems).mockReturnValue(result({ isPending: true }));
    const onRetryDogs = vi.fn();
    render(
      <PersonOpenItems
        personId="p1"
        dogIds={undefined}
        dogsError={new Error('dogs failed')}
        onRetryDogs={onRetryDogs}
      />
    );
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    screen.getAllByRole('button', { name: 'Try again' })[0]?.click();
    expect(onRetryDogs).toHaveBeenCalled();
  });

  it('shows empty sections plainly', () => {
    vi.mocked(hooks.usePersonOpenItems).mockReturnValue(
      result({ data: { hasAccount: true, waitlist: [], carts: [] } })
    );
    render(ui());
    expect(screen.getByText('Not waiting on any class.')).toBeInTheDocument();
    expect(screen.getByText('No unpaid carts.')).toBeInTheDocument();
  });
});

describe('cartState', () => {
  const now = new Date('2026-12-23T00:00:00Z');
  it('names checkout started before an expired hold', () => {
    expect(
      hooks.cartState(cart({ checkoutStarted: true, expiresAt: '2026-01-01T00:00:00Z' }), now)
    ).toBe('checkout started, not paid');
  });
  it('names an expired hold', () => {
    expect(hooks.cartState(cart({ expiresAt: '2026-12-22T00:00:00Z' }), now)).toBe(
      'hold expired, not paid'
    );
  });
  it('is plain not paid while the hold runs', () => {
    expect(hooks.cartState(cart(), now)).toBe('not paid');
  });
});

describe('row mappers', () => {
  it('drops empty carts: an opened class step or a cleared cart is nothing unpaid', () => {
    const row = {
      id: 'c',
      total_cents: 0,
      expires_at: null,
      stripe_checkout_session_id: null,
      updated_at: '2026-12-20T00:00:00Z',
      show: null,
    };
    const carts = hooks.toUnpaidCarts([
      { ...row, id: 'empty', entry_cart_items: [{ count: 0 }] },
      { ...row, id: 'none', entry_cart_items: null },
      { ...row, id: 'full', entry_cart_items: [{ count: 1 }] },
    ]);
    expect(carts.map(cart => cart.id)).toEqual(['full']);
  });
  it('maps a cart row with its item count', () => {
    expect(
      hooks.toCart({
        id: 'c1',
        total_cents: null,
        expires_at: null,
        stripe_checkout_session_id: 'cs_1',
        updated_at: '2026-12-20T00:00:00Z',
        show: { id: 's1', name: 'Spring Scent' },
        entry_cart_items: [{ count: 3 }],
      })
    ).toMatchObject({
      totalCents: 0,
      itemCount: 3,
      checkoutStarted: true,
      showName: 'Spring Scent',
    });
  });
  it('maps a waitlist row, preferring the call name', () => {
    expect(
      hooks.toWaitlistPlace({
        id: 'w1',
        status: 'waiting',
        position: 2,
        offer_expires_at: null,
        classes: {
          name: 'Containers',
          trials: { date: '2027-03-06', shows: { id: 's1', name: 'Spring' } },
        },
        dogs: { name: 'CH Pepper of Somewhere', call_name: 'Pepper' },
      })
    ).toMatchObject({ dogName: 'Pepper', showId: 's1', trialDate: '2027-03-06' });
  });
});
