import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useWaitlistManagementData } from '../useWaitlistManagementData';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import type { WaitlistEntry } from '../types';
import { supabase } from '@/lib/supabase';
import {
  getClassesWithWaitlistCounts,
  getWaitlistByClass,
  promoteWaitlistEntry,
  removeFromWaitlist,
  sendWaitlistOfferMessage,
} from '@/services/database/waitlists';
import {
  WaitlistEntryNotDeletedError,
  WAITLIST_ENTRY_GONE_MESSAGE,
} from '@/services/database/waitlists/deleteWaitlistEntryErrors';

vi.mock('@/hooks/queries/useJudgeDayCapacity', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useJudgeDayCapacity')>()),
  useJudgeDayCapacity: () => ({ judgeDays: [] }),
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: vi.fn(),
    },
  },
}));

vi.mock('sonner', () => ({
  toast: { warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/services/database/waitlists', () => ({
  getClassesWithWaitlistCounts: vi.fn().mockResolvedValue({ data: [], error: null }),
  getWaitlistOffersByClass: vi.fn().mockResolvedValue({ data: [], error: null }),
  getWaitlistByClass: vi.fn().mockResolvedValue({ data: [], error: null }),
  promoteWaitlistEntry: vi.fn(),
  removeFromWaitlist: vi.fn(),
  sendWaitlistOfferMessage: vi.fn(),
}));

const createWrapper = () => {
  const queryClient = createTestQueryClient();
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
};

describe('useWaitlistManagementData — offer notification', () => {
  const sampleEntry = {
    id: 'wl-1',
    class_id: 'class-1',
    dog_id: 'dog-1',
    exhibitor_id: 'person-1',
    handler_id: null,
    position: 1,
    status: 'waiting',
    joined_via: 'online' as const,
    offered_at: null,
    offer_expires_at: null,
    created_at: null,
    updated_at: null,
    dog: { id: 'dog-1', name: 'Best In Show Rex', call_name: 'Rex' },
    class: {
      id: 'class-1',
      name: 'Novice A',
      class_number: '1',
      max_entries: 10,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(promoteWaitlistEntry).mockResolvedValue('pending-payment-entry-1');
    vi.mocked(supabase.functions.invoke).mockResolvedValue({
      data: { url: 'https://checkout.stripe.com/c/pay/cs_waitlist_1' },
      error: null,
    });
    vi.mocked(sendWaitlistOfferMessage).mockResolvedValue('sent');
  });

  async function offer(entry: WaitlistEntry = sampleEntry) {
    const { result } = renderHook(() => useWaitlistManagementData('show-77'), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => {
      result.current.setActionDialog({ open: true, action: 'offer', entry });
    });
    await act(async () => {
      await result.current.handleOfferSpot();
    });
    return { result };
  }

  // MYK9-1003: the database writes the message (send_waitlist_offer_message),
  // through the same function an automatic offer uses.
  it('sends the in-app message through the database with the payment link', async () => {
    await offer();

    expect(supabase.functions.invoke).toHaveBeenCalledWith('stripe-payment-link', {
      body: {
        entry_ids: ['pending-payment-entry-1'],
        success_url:
          'http://localhost:3000/shows/show-77?payment=success&session_id={CHECKOUT_SESSION_ID}',
        cancel_url:
          'http://localhost:3000/shows/show-77?payment=cancelled&session_id={CHECKOUT_SESSION_ID}',
      },
    });
    expect(sendWaitlistOfferMessage).toHaveBeenCalledWith(
      'wl-1',
      'https://checkout.stripe.com/c/pay/cs_waitlist_1'
    );
    // A successful in-app delivery must NOT raise the "couldn't reach" warning.
    expect(vi.mocked(toast.warning)).not.toHaveBeenCalled();
  });

  it('shows the database refusal when the trial has already taken place', async () => {
    const message = 'This trial has already taken place, so its wait list spots cannot be offered.';
    vi.mocked(promoteWaitlistEntry).mockRejectedValue(
      Object.assign(new Error(message), { code: '22023' })
    );
    const { result } = await offer();
    expect(result.current.error).toBe(message);
  });

  it('keeps the generic message for any other offer failure', async () => {
    vi.mocked(promoteWaitlistEntry).mockRejectedValue(new Error('db down'));
    const { result } = await offer();
    expect(result.current.error).toBe(
      "We couldn't finish offering this spot. Press Try again to reload the list, and check the Offered list before you offer it again."
    );
  });

  it('does not message when the offer mutation fails', async () => {
    vi.mocked(promoteWaitlistEntry).mockRejectedValue(new Error('db down'));
    await offer();
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
    expect(sendWaitlistOfferMessage).not.toHaveBeenCalled();
  });

  it('MYK9-1976: says what to change when the refund policy is too long for the payment page', async () => {
    const tooLong =
      'The refund policy is too long for the payment page. Shorten the policy notes or the policy text on the Withdrawal policy card, then try again.';
    vi.mocked(supabase.functions.invoke).mockResolvedValue({
      data: null,
      error: Object.assign(new Error('non-2xx'), {
        context: { json: async () => ({ error: tooLong }) },
      }),
    });
    await offer();
    expect(toast.warning).toHaveBeenCalledWith(
      `Spot offered, but no payment link was made. ${tooLong}`
    );
  });

  it('still messages, without a link, when payment link creation fails', async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValue({
      data: null,
      error: new Error('link failed'),
    });
    await offer();
    expect(toast.warning).toHaveBeenCalledWith(
      'Spot offered, but the payment link could not be created. Request payment from the entry list.'
    );
    expect(sendWaitlistOfferMessage).toHaveBeenCalledWith('wl-1', null);
  });

  it('does not create an online payment link for mail-in waitlist rows', async () => {
    await offer({ ...sampleEntry, joined_via: 'mail_in' });
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
    expect(sendWaitlistOfferMessage).toHaveBeenCalledWith('wl-1', null);
  });

  // The offer is time-boxed, so the secretary must be told the exhibitor could
  // not be reached in-app, to contact them another way.
  it('tells the secretary when the exhibitor has no app account', async () => {
    vi.mocked(sendWaitlistOfferMessage).mockResolvedValue('no_account');
    await offer();
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith(
      'Spot offered. This exhibitor has no app account yet, so contact them another way.'
    );
  });

  it('tells the secretary when the message could not be sent', async () => {
    vi.mocked(sendWaitlistOfferMessage).mockRejectedValue(new Error('network'));
    await offer();
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith(
      "Spot offered, but the in-app notification didn't send."
    );
  });

  // The judge-day cards are their own query; without this they keep the old Full / spots figures.
  it('re-reads the judge-day capacity cards after an offer', async () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderHook(() => useWaitlistManagementData('show-77'), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client: queryClient }, children),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => {
      result.current.setActionDialog({ open: true, action: 'offer', entry: sampleEntry });
    });
    await act(async () => {
      await result.current.handleOfferSpot();
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: judgeDayCapacityKey('show-77') });
  });
});

// MYK9-1000 Codex round 2: a Remove that deleted nothing (already removed or
// claimed elsewhere) must not read as a success, nor as a generic failure.
describe('useWaitlistManagementData — remove that deleted nothing', () => {
  const entry = {
    id: 'wl-9',
    class_id: 'class-1',
    dog_id: 'dog-1',
    exhibitor_id: 'person-1',
    handler_id: null,
    position: 1,
    status: 'waiting',
    joined_via: 'online' as const,
    offered_at: null,
    offer_expires_at: null,
    created_at: null,
    updated_at: null,
  } as WaitlistEntry;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getClassesWithWaitlistCounts).mockResolvedValue({
      data: [
        {
          id: 'class-1',
          name: 'Novice A',
          class_number: '1',
          max_entries: null,
          trial_id: 't1',
          trial: null,
          accepted_count: 0,
          waitlist_count: 1,
        },
      ],
      error: null,
    });
  });

  async function remove() {
    const { result } = renderHook(() => useWaitlistManagementData('show-77'), {
      wrapper: createWrapper(),
    });
    // The tab lists the show's waiting classes; class-1 has a queue, so a reload re-reads it.
    await waitFor(() => expect(getWaitlistByClass).toHaveBeenCalledWith('class-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => {
      result.current.setActionDialog({ open: true, action: 'remove', entry });
    });
    vi.mocked(getWaitlistByClass).mockClear();
    await act(async () => {
      await result.current.handleRemoveFromWaitlist();
    });
    return { result };
  }

  it('reloads the list and says the dog is no longer on it', async () => {
    vi.mocked(removeFromWaitlist).mockResolvedValue({
      data: null,
      error: new WaitlistEntryNotDeletedError(WAITLIST_ENTRY_GONE_MESSAGE),
    });

    const { result } = await remove();

    expect(getWaitlistByClass).toHaveBeenCalledWith('class-1');
    expect(result.current.error).toBe(WAITLIST_ENTRY_GONE_MESSAGE);
  });

  it('keeps the generic message for a real failure', async () => {
    vi.mocked(removeFromWaitlist).mockResolvedValue({
      data: null,
      error: Object.assign(new Error('db down'), { name: 'DatabaseError' }) as never,
    });

    const { result } = await remove();

    expect(result.current.error).toBe(
      "We couldn't remove this dog from the waitlist. Press Try again to reload the list, and remove the dog again if it is still there."
    );
  });
});

// MYK9-1133: a class's capacity figure built from entries this account may not
// read must never reach the page as a successful number. A withheld entries
// scope is an error for the whole read, so no class (and no Offer Spot, which
// the table enables from accepted_count < max_entries) is built from it.
describe('useWaitlistManagementData — withheld capacity data', () => {
  it("shows the read error and no classes when the show entries scope is another account's", async () => {
    const withheld = new Error('The device copy of show-77 was saved by a different account.');
    withheld.name = 'ForeignReplicaScopeError';
    vi.mocked(getClassesWithWaitlistCounts).mockResolvedValueOnce({
      data: [],
      error: withheld,
    } as never);

    const { result } = renderHook(() => useWaitlistManagementData('show-77'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(result.current.groups).toEqual([]);
  });
});
