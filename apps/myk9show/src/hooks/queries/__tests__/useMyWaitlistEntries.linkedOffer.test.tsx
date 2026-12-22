/**
 * MYK9-3371: a new-offer notification opened while My Shows still holds the old wait-list row.
 * The list is kept for five minutes, so the linked row's own read is what notices the change.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useWaitlistActions } from '@/pages/MyEntriesPage/modules/useWaitlistActions';
import { waitlistOfferTargetId } from '@/pages/MyEntriesPage/modules/waitlistOfferState';
import { useMyWaitlistEntries } from '../useMyWaitlistEntries';

const server = vi.hoisted(() => ({
  active: [] as unknown[],
  linked: null as unknown,
  listError: null as unknown,
  listReads: 0,
  linkedReads: 0,
}));

const toastSpy = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: toastSpy }));

vi.mock('@/services/database/supabaseClient', () => {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  builder.select = vi.fn(chain);
  builder.eq = vi.fn(chain);
  builder.in = vi.fn(chain);
  builder.order = vi.fn(async () => {
    server.listReads += 1;
    return { data: server.active, error: server.listError };
  });
  builder.maybeSingle = vi.fn(async () => {
    server.linkedReads += 1;
    return { data: server.linked, error: null };
  });
  return { supabase: { from: vi.fn(() => builder), functions: { invoke: vi.fn() } } };
});

function row(id: string, status: string) {
  return {
    id,
    class_id: `class-${id}`,
    position: 1,
    status,
    joined_via: 'online',
    offered_at: null,
    offer_expires_at: status === 'offered' ? '2099-01-01T00:00:00Z' : null,
    promoted_entry_id: status === 'offered' ? 'entry-1' : null,
    created_at: '2026-09-01T12:00:00.000Z',
    classes: { name: 'Interior Advanced', trials: { shows: { name: 'Heartland' } } },
    dogs: { name: 'Juni', call_name: 'Juni' },
    exhibitor_profiles: { people: { first_name: 'Test', last_name: 'User' } },
  };
}

/** My Shows as the app holds it: five-minute freshness, then a link arriving on the same page. */
async function openListThenFollowLink(held: unknown[], serverNow: () => void) {
  server.active = held;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 5 * 60 * 1000 } },
  });
  const seen: { status: string | undefined; settling: boolean }[] = [];
  const view = renderHook(
    ({ link }: { link: string | null }) => {
      const result = useMyWaitlistEntries('exhibitor-1', link);
      if (link) {
        seen.push({
          status: result.entries.find(entry => entry.id === link)?.status,
          settling: result.isSettlingLink,
        });
      }
      return result;
    },
    {
      initialProps: { link: null as string | null },
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client }, children),
    }
  );
  await waitFor(() => expect(view.result.current.entries).toHaveLength(held.length));
  serverNow();
  view.rerender({ link: 'w1' });
  return { ...view, seen };
}

describe('MYK9-3371 a linked offer the held wait list has not seen', () => {
  beforeEach(() => {
    server.active = [];
    server.linked = null;
    server.listError = null;
    toastSpy.error.mockClear();
    server.listReads = 0;
    server.linkedReads = 0;
  });

  it('reads the list again when the linked row has become an offer', async () => {
    const { result, seen } = await openListThenFollowLink([row('w1', 'waiting')], () => {
      server.active = [row('w1', 'offered')];
      server.linked = row('w1', 'offered');
    });

    await waitFor(() => expect(result.current.entries[0].status).toBe('offered'));
    await waitFor(() => expect(result.current.isSettlingLink).toBe(false));
    // The page must not land on the old row while the two still disagree.
    expect(seen.filter(s => s.status === 'waiting' && !s.settling)).toEqual([]);
    expect(server.listReads).toBe(2);
  });

  it('stops counting a held offer the linked read finds closed', async () => {
    const { result } = await openListThenFollowLink([row('w1', 'offered')], () => {
      server.active = [];
      server.linked = row('w1', 'expired');
    });

    await waitFor(() => expect(result.current.activePositionCount).toBe(0));
    expect(result.current.entries.map(entry => entry.status)).toEqual(['expired']);
  });

  it('drops a held row the server no longer has', async () => {
    const { result } = await openListThenFollowLink([row('w1', 'waiting')], () => {
      server.active = [];
      server.linked = null;
    });

    await waitFor(() => expect(result.current.entries).toEqual([]));
  });

  it('does not read the list again when the two agree', async () => {
    server.linked = row('w1', 'offered');
    const { result } = await openListThenFollowLink([row('w1', 'offered')], () => {});

    await waitFor(() => expect(result.current.isSettlingLink).toBe(false));
    expect(server.listReads).toBe(1);
    expect(server.linkedReads).toBe(1);
  });

  it('reads once, not in a loop, when the two still disagree afterwards', async () => {
    const { result } = await openListThenFollowLink([row('w1', 'waiting')], () => {
      server.linked = row('w1', 'offered');
    });

    await waitFor(() => expect(server.listReads).toBe(2));
    await waitFor(() => expect(result.current.isSettlingLink).toBe(false));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(server.listReads).toBe(2);
  });

  it('says so and does not settle on the held row when the second read fails', async () => {
    const { result } = await openListThenFollowLink([row('w1', 'waiting')], () => {
      server.listError = { message: 'outage' };
      server.linked = row('w1', 'offered');
    });

    await waitFor(() => expect(toastSpy.error).toHaveBeenCalledTimes(1));
    expect(toastSpy.error).toHaveBeenCalledWith(
      'We could not refresh your waitlist.',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Try again' }) })
    );
    expect(result.current.isSettlingLink).toBe(true);
    expect(server.listReads).toBe(2);

    const retry = () =>
      act(() => toastSpy.error.mock.lastCall![1].action.onClick({ preventDefault: vi.fn() }));

    // A retry that fails too offers Try again again.
    retry();
    await waitFor(() => expect(server.listReads).toBe(3));
    await waitFor(() => expect(toastSpy.error).toHaveBeenCalledTimes(2));
    expect(result.current.isSettlingLink).toBe(true);

    toastSpy.dismiss.mockClear();
    server.listError = null;
    server.active = [row('w1', 'offered')];
    retry();

    await waitFor(() => expect(result.current.entries[0].status).toBe('offered'));
    await waitFor(() => expect(result.current.isSettlingLink).toBe(false));
    expect(toastSpy.dismiss).toHaveBeenCalledWith('waitlist-out-of-date');
  });

  it('reads the linked row again when the same link is followed a second time', async () => {
    server.linked = row('w1', 'waiting');
    const { result, rerender } = await openListThenFollowLink([row('w1', 'waiting')], () => {});
    await waitFor(() => expect(server.linkedReads).toBe(1));
    await waitFor(() => expect(result.current.isSettlingLink).toBe(false));

    rerender({ link: null });
    server.active = [row('w1', 'offered')];
    server.linked = row('w1', 'offered');
    rerender({ link: 'w1' });

    await waitFor(() => expect(result.current.entries[0].status).toBe('offered'));
  });
});

describe('MYK9-3371 landing on a followed link', () => {
  it('waits until the link has been read, then lands', () => {
    const target = document.body.appendChild(document.createElement('div'));
    target.id = waitlistOfferTargetId('w1');
    target.tabIndex = -1;
    target.scrollIntoView = vi.fn();
    const idle = { mutate: vi.fn(), isPending: false, isError: false, error: null };
    const params = new URLSearchParams('waitlistOffer=w1');

    const { rerender, unmount } = renderHook(
      ({ isSettlingLink }) =>
        useWaitlistActions(
          {
            entries: [],
            withdraw: idle,
            startPayment: idle,
            decline: idle,
            refetchWaitlistOffers: vi.fn(),
            isSettlingLink,
          } as unknown as Parameters<typeof useWaitlistActions>[0],
          'w1',
          params,
          vi.fn()
        ),
      { initialProps: { isSettlingLink: true } }
    );
    expect(target.scrollIntoView).not.toHaveBeenCalled();

    rerender({ isSettlingLink: false });
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1);

    unmount();
    target.remove();
  });
});
