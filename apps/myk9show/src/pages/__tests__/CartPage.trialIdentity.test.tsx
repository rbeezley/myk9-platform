/**
 * MYK9-3292: the same dog in the same class on two days made two cart lines that
 * read identically. Each line now names its trial's day and label, the dog's full
 * call name, and its Remove button removes exactly that line.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';

const cartState = vi.hoisted(() => ({
  cart: null as Record<string, unknown> | null,
  items: [] as unknown[],
}));
const removeItem = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: { id: 'exhibitor-1' }, isLoading: false }),
}));
vi.mock('@/hooks/queries/useCartCapacity', () => ({
  useCartCapacity: () => ({
    judgeDays: [],
    classSpots: [],
    judgeNameById: new Map(),
    isLoading: false,
    isFetching: false,
    error: null,
    isError: false,
    refetch: async () => ({ data: { judgeDays: [], classSpots: [] }, isError: false }),
  }),
}));
vi.mock('@/store/cartStore', () => ({
  useCartStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      cart: cartState.cart ? { ...cartState.cart, items: cartState.items } : null,
      error: null,
      paymentLinkFacts: null,
      isLoading: false,
      loadInitiated: true,
      pendingCartWrites: 0,
      droppedClosedClassItems: [],
      removeItem,
      clearCart: vi.fn(),
      setError: vi.fn(),
      loadActiveCart: vi.fn().mockResolvedValue(null),
      checkoutWithWaitlist: vi.fn(),
      dismissDroppedClosedClassItems: vi.fn(),
      dismissPaymentLinkFacts: vi.fn(),
    }),
  useCartItems: () => cartState.items,
}));
vi.mock('@/components/cart/CartSummary', () => ({
  CartSummary: () => <button type="button">Checkout</button>,
}));

import CartPage from '@/pages/CartPage';

const TRIALS = [
  { id: 'sat-1', name: 'Saturday T1', date: '2027-01-16', timezone: 'America/Chicago' },
  { id: 'sat-2', name: 'Saturday T2', date: '2027-01-16', timezone: 'America/Chicago' },
  { id: 'sun-1', name: 'Sunday T1', date: '2027-01-17', timezone: 'America/Chicago' },
];

function line(id: string, trialId: string, callName: string, breed: string) {
  return {
    id,
    cart_id: 'cart-1',
    class_id: `class-${trialId}`,
    dog_id: `dog-${callName}`,
    handler_id: null,
    entry_fee_cents: 3000,
    jump_height: null,
    special_requests: null,
    dog: {
      id: `dog-${callName}`,
      name: `${callName} Registered`,
      call_name: callName,
      registrations: [{ id: `reg-${callName}`, created_at: '2026-01-01', breed }],
    },
    class: { id: `class-${trialId}`, name: 'Interior Novice A', level: null, trial_id: trialId },
  };
}

describe('CartPage trial identity (MYK9-3292)', () => {
  beforeEach(() => {
    removeItem.mockReset().mockResolvedValue(true);
    cartState.cart = {
      id: 'cart-1',
      show_id: 'show-1',
      exhibitor_id: 'exhibitor-1',
      show: {
        id: 'show-1',
        name: 'Winter Scent',
        start_date: '2027-01-16',
        entry_close_date: '2027-01-10',
        trials: TRIALS,
      },
    };
    cartState.items = [
      line('willow-sat', 'sat-1', 'Willow', 'Belgian Tervuren'),
      line('willow-sun', 'sun-1', 'Willow', 'Belgian Tervuren'),
      line('willa-sat2', 'sat-2', 'Willa', 'Nova Scotia Duck Tolling Retriever'),
    ];
  });

  it('names each line’s day and trial, including two trials on one day', () => {
    render(<CartPage />);

    expect(screen.getByText('Sat Jan 16 · Saturday T1')).toBeInTheDocument();
    expect(screen.getByText('Sat Jan 16 · Saturday T2')).toBeInTheDocument();
    expect(screen.getByText('Sun Jan 17 · Sunday T1')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Willow' })).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Willa' })).toBeInTheDocument();
    expect(screen.getByText('(Nova Scotia Duck Tolling Retriever)')).toBeInTheDocument();
  });

  it('removes the Sunday line, not the Saturday one with the same dog and class', async () => {
    const { user } = render(<CartPage />);

    await user.click(
      screen.getByRole('button', {
        name: 'Remove Willow, Interior Novice A, Sun Jan 17 · Sunday T1',
      })
    );

    expect(removeItem).toHaveBeenCalledTimes(1);
    expect(removeItem).toHaveBeenCalledWith('willow-sun');
  });

  it('tells two same-day trials with the same name apart by their numbers', () => {
    (cartState.cart as { show: { trials: unknown[] } }).show.trials = [
      { id: 'sat-1', name: 'Saturday', trial_number: '1', date: '2027-01-16', timezone: null },
      { id: 'sat-2', name: 'Saturday', trial_number: '2', date: '2027-01-16', timezone: null },
    ];
    cartState.items = [
      line('willow-t1', 'sat-1', 'Willow', 'Belgian Tervuren'),
      line('willow-t2', 'sat-2', 'Willow', 'Belgian Tervuren'),
    ];
    render(<CartPage />);

    expect(
      screen.getByRole('button', {
        name: 'Remove Willow, Interior Novice A, Sat Jan 16 · Saturday (1)',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Remove Willow, Interior Novice A, Sat Jan 16 · Saturday (2)',
      })
    ).toBeInTheDocument();
  });

  it('leaves every line’s fee unchanged', () => {
    render(<CartPage />);

    expect(screen.getAllByText('$30.00')).toHaveLength(3);
  });
});
