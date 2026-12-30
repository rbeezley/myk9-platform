import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { render } from '@/test/utils/testUtils';
import { STORAGE_KEYS } from '@/constants/storageKeys';

const verifyCheckoutSessionMock = vi.hoisted(() => vi.fn());
const resetCartMock = vi.hoisted(() => vi.fn());
const entriesRows = vi.hoisted(() => ({ value: [] as unknown[] }));
const pruneDraftsMock = vi.hoisted(() => vi.fn());
const getSessionMock = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/pruneWizardDraftsForFiledEntries', () => ({
  pruneWizardDraftsForFiledEntries: pruneDraftsMock,
}));

vi.mock('@/lib/stripe', () => ({
  verifyCheckoutSession: verifyCheckoutSessionMock,
}));

vi.mock('@/store/cartStore', () => ({
  useCartStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      reset: resetCartMock,
    }),
}));

vi.mock('@/lib/supabase', () => {
  const builder: Record<string, unknown> = {
    select: vi.fn(() => builder),
    in: vi.fn(() => Promise.resolve({ data: entriesRows.value, error: null })),
  };

  return {
    supabase: {
      from: vi.fn(() => builder),
      auth: {
        getSession: getSessionMock,
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: vi.fn() } },
        })),
      },
    },
  };
});

import CheckoutSuccessPage from '@/pages/CheckoutSuccessPage';

describe('CheckoutSuccessPage split checkout summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    entriesRows.value = [];
    getSessionMock.mockResolvedValue({ data: { session: null } });
  });

  it('uses a skeleton, not a spinner, while payment verification is pending', () => {
    verifyCheckoutSessionMock.mockReturnValue(new Promise(() => {}));

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?session_id=cs_test_loading',
    });

    expect(screen.getByRole('status', { name: 'Verifying payment' })).toBeInTheDocument();
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(screen.queryByText('Verifying your payment...')).not.toBeInTheDocument();
  });

  it('shows the paid and waitlisted split after a mixed checkout returns from Stripe', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.CART_SPLIT_CHECKOUT,
      JSON.stringify({
        correlationId: 'split-1',
        showId: 'show-1',
        confirmedEntryCount: 1,
        waitlistEntries: [
          {
            id: 'wait-1',
            class_id: 'class-full',
            dog_id: 'dog-1',
            exhibitor_id: 'exhibitor-1',
            handler_id: null,
            position: 2,
            status: 'waiting',
            className: 'Full Class',
          },
        ],
      })
    );
    verifyCheckoutSessionMock.mockResolvedValue({
      success: true,
      orderId: 'order-1',
      showId: 'show-1',
      showName: 'Summer Show',
      totalAmountCents: 2500,
      entryIds: ['entry-1'],
      confirmationNumber: 'pi_123',
    });
    entriesRows.value = [
      {
        id: 'entry-1',
        armband: '101',
        dogs: { name: 'Scout', call_name: 'Scout' },
        classes: { name: 'Open Class', level: 'Novice' },
      },
    ];

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?session_id=cs_test_123&split=split-1',
    });

    await waitFor(() => expect(screen.getByText('pi_123')).toBeInTheDocument());
    expect(screen.getByText(/Paid: 1 entry/i)).toBeInTheDocument();
    expect(screen.getByText(/Waitlisted: 1 entry/i)).toBeInTheDocument();
    expect(screen.getByText(/Full Class #2/i)).toBeInTheDocument();
    expect(resetCartMock).toHaveBeenCalled();
    expect(sessionStorage.getItem(STORAGE_KEYS.CART_SPLIT_CHECKOUT)).toContain('split-1');
  });

  it('renders the existing success page as a waitlist-only confirmation', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.CART_SPLIT_CHECKOUT,
      JSON.stringify({
        correlationId: 'split-2',
        showId: 'show-1',
        confirmedEntryCount: 0,
        waitlistEntries: [
          {
            id: 'wait-1',
            class_id: 'class-full',
            dog_id: 'dog-1',
            exhibitor_id: 'exhibitor-1',
            handler_id: null,
            position: 2,
            status: 'waiting',
            className: 'Full Class',
          },
        ],
      })
    );

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?waitlist=1&split=split-2',
    });

    await waitFor(() => expect(screen.getByText('Added to Waitlist')).toBeInTheDocument());
    expect(
      screen.getByText(/We'll notify you if a spot opens up from the waitlist\./i)
    ).toBeInTheDocument();
    expect(screen.queryByText('Order Total')).not.toBeInTheDocument();
    expect(verifyCheckoutSessionMock).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STORAGE_KEYS.CART_SPLIT_CHECKOUT)).toContain('split-2');
  });

  it('keeps waitlist-only confirmation stable across StrictMode effect replay', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.CART_SPLIT_CHECKOUT,
      JSON.stringify({
        correlationId: 'split-strict',
        showId: 'show-1',
        confirmedEntryCount: 0,
        waitlistEntries: [
          {
            id: 'wait-strict',
            class_id: 'class-full',
            dog_id: 'dog-1',
            exhibitor_id: 'exhibitor-1',
            handler_id: null,
            position: 1,
            status: 'waiting',
            className: 'Full Class',
          },
        ],
      })
    );

    render(
      <StrictMode>
        <CheckoutSuccessPage />
      </StrictMode>,
      { initialRoute: '/checkout/success?waitlist=1&split=split-strict' }
    );

    await waitFor(() => expect(screen.getByText('Added to Waitlist')).toBeInTheDocument());
    expect(
      screen.queryByRole('heading', { name: 'Waitlist Confirmation Unavailable' })
    ).not.toBeInTheDocument();
  });

  it('does not render stale same-show same-count waitlist data for a later Stripe return', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.CART_SPLIT_CHECKOUT,
      JSON.stringify({
        correlationId: 'split-stale',
        showId: 'show-1',
        confirmedEntryCount: 1,
        waitlistEntries: [
          {
            id: 'wait-stale',
            class_id: 'class-full',
            dog_id: 'dog-1',
            exhibitor_id: 'exhibitor-1',
            handler_id: null,
            position: 9,
            status: 'waiting',
            className: 'Old Full Class',
          },
        ],
      })
    );
    verifyCheckoutSessionMock.mockResolvedValue({
      success: true,
      orderId: 'order-2',
      showId: 'show-1',
      showName: 'Summer Show',
      totalAmountCents: 2500,
      entryIds: ['entry-1'],
      confirmationNumber: 'pi_456',
    });
    entriesRows.value = [
      {
        id: 'entry-1',
        armband: '102',
        dogs: { name: 'Scout', call_name: 'Scout' },
        classes: { name: 'Open Class', level: 'Novice' },
      },
    ];

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?session_id=cs_test_456&split=split-current',
    });

    await waitFor(() => expect(screen.getByText('pi_456')).toBeInTheDocument());
    expect(screen.queryByText(/Entry Summary:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Old Full Class #9/i)).not.toBeInTheDocument();
    expect(sessionStorage.getItem(STORAGE_KEYS.CART_SPLIT_CHECKOUT)).toContain('split-stale');
  });

  // MYK9-3795: wait-list lines are filed at the Pay tap, so the saved wizard draft must drop
  // them once the exhibitor is back, or the wizard offers them again as new picks.
  const waitlistSummary = (correlationId: string, confirmedEntryCount: number) =>
    JSON.stringify({
      correlationId,
      showId: 'show-1',
      confirmedEntryCount,
      waitlistEntries: [
        {
          id: 'wait-1',
          class_id: 'class-full',
          dog_id: 'dog-1',
          exhibitor_id: 'exhibitor-1',
          handler_id: null,
          position: 2,
          status: 'waiting',
          className: 'Full Class',
        },
      ],
    });

  it('retires the wait-listed lines from the saved draft after a mixed card checkout', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'auth-user-1' } } } });
    sessionStorage.setItem(STORAGE_KEYS.CART_SPLIT_CHECKOUT, waitlistSummary('split-mixed', 1));
    verifyCheckoutSessionMock.mockResolvedValue({
      success: true,
      orderId: 'order-1',
      showId: 'show-1',
      showName: 'Summer Show',
      totalAmountCents: 2500,
      entryIds: ['entry-1'],
      confirmationNumber: 'pi_mixed',
    });
    entriesRows.value = [
      {
        id: 'entry-1',
        armband: '101',
        dog_id: 'dog-2',
        class_id: 'class-open',
        dogs: { name: 'Scout', call_name: 'Scout' },
        classes: { name: 'Open Class', level: 'Novice' },
      },
    ];

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?session_id=cs_test_mixed&split=split-mixed',
    });

    await waitFor(() =>
      expect(pruneDraftsMock).toHaveBeenCalledWith({
        showId: 'show-1',
        userId: 'auth-user-1',
        filed: [{ dogId: 'dog-1', classId: 'class-full' }],
      })
    );
    await waitFor(() =>
      expect(pruneDraftsMock).toHaveBeenCalledWith({
        showId: 'show-1',
        userId: 'auth-user-1',
        filed: [{ dogId: 'dog-2', classId: 'class-open' }],
      })
    );
  });

  it('retires the wait-listed lines from the saved draft when nothing was left to pay', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'auth-user-1' } } } });
    sessionStorage.setItem(STORAGE_KEYS.CART_SPLIT_CHECKOUT, waitlistSummary('split-only', 0));

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?waitlist=1&split=split-only',
    });

    await waitFor(() => expect(screen.getByText('Added to Waitlist')).toBeInTheDocument());
    await waitFor(() =>
      expect(pruneDraftsMock).toHaveBeenCalledWith({
        showId: 'show-1',
        userId: 'auth-user-1',
        filed: [{ dogId: 'dog-1', classId: 'class-full' }],
      })
    );
  });

  it('leaves the saved draft alone when the split summary belongs to another checkout', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'auth-user-1' } } } });
    sessionStorage.setItem(STORAGE_KEYS.CART_SPLIT_CHECKOUT, waitlistSummary('split-old', 0));

    render(<CheckoutSuccessPage />, {
      initialRoute: '/checkout/success?waitlist=1&split=split-other',
    });

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Waitlist Confirmation Unavailable' })
      ).toBeInTheDocument()
    );
    expect(pruneDraftsMock).not.toHaveBeenCalled();
  });
});
