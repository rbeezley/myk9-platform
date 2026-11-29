import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClientProvider, onlineManager, useQuery } from '@tanstack/react-query';
import { createAppQueryClient } from './queryClient';

/**
 * MYK9-2595: a reconnect refetches only queries whose data is stale or missing.
 * It used to refetch every mounted query (`refetchOnReconnect: 'always'`), so
 * each Wi-Fi flap at a venue re-sent every read on the page.
 *
 * Counts real `queryFn` calls against the app's own client defaults. The
 * reconnect is driven through `onlineManager`, the trigger TanStack and
 * `useRefetchQueriesOnReconnect` (MYK9-365) both use.
 */

function reconnect() {
  act(() => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
}

const settle = () => new Promise(resolve => setTimeout(resolve, 100));

describe('app query client on reconnect', () => {
  beforeEach(() => {
    onlineManager.setOnline(true);
  });

  afterEach(() => {
    // `onlineManager` is a module singleton shared by every test in the run.
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  // A query that can run offline (`networkMode: 'always'`) answers from the device
  // while there is no signal, so that answer is provisional and fresh-looking.
  // It must recheck the server on every reconnect, as it did under 'always'
  // (review of #4610: the ringside front door kept "couldn't confirm").
  it('still refetches an offline-capable query with fresh data', async () => {
    const client = createAppQueryClient();
    const queryFn = vi.fn().mockResolvedValue({ entered: false });
    function Screen() {
      useQuery({ queryKey: ['answered-offline'], queryFn, networkMode: 'always' });
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>
    );
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    reconnect();

    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    client.clear();
  });

  // Second review of #4610: 'offlineFirst' reads (show entries, dogs) also
  // answer from the device offline. The rule names the one mode that cannot.
  it('still refetches an offlineFirst query with fresh data', async () => {
    const client = createAppQueryClient();
    const queryFn = vi.fn().mockResolvedValue(['entry']);
    function Screen() {
      useQuery({ queryKey: ['offline-first'], queryFn, networkMode: 'offlineFirst' });
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>
    );
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    reconnect();

    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    client.clear();
  });

  it('lets a query that runs offline opt out explicitly', async () => {
    const client = createAppQueryClient();
    const queryFn = vi.fn().mockResolvedValue('data');
    function Screen() {
      useQuery({ queryKey: ['opt-out'], queryFn, networkMode: 'always', refetchOnReconnect: true });
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>
    );
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    reconnect();
    await settle();

    expect(queryFn).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it('does not refetch a query whose data is still fresh', async () => {
    const client = createAppQueryClient();
    const queryFn = vi.fn().mockResolvedValue('data');
    function Screen() {
      useQuery({ queryKey: ['fresh'], queryFn });
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>
    );
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    reconnect();
    await settle();

    expect(queryFn).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it('refetches a query whose data has gone stale', async () => {
    const client = createAppQueryClient();
    const queryFn = vi.fn().mockResolvedValue('data');
    function Screen() {
      useQuery({ queryKey: ['stale'], queryFn, staleTime: 0 });
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>
    );
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    reconnect();

    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    client.clear();
  });

  // MYK9-365: a read that failed while offline holds no data, so it counts as
  // stale and still recovers when signal returns.
  it('refetches a query that failed with no data, as after a cold offline boot', async () => {
    const client = createAppQueryClient();
    const queryFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue('data');
    function Screen() {
      useQuery({ queryKey: ['failed-offline'], queryFn, retry: false });
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>
    );
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    reconnect();

    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    client.clear();
  });
});
