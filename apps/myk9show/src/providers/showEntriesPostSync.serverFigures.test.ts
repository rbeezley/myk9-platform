/**
 * MYK9-3883: the pass that runs as a page opens does not ask the server again for figures the
 * page has just read from it.
 */
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invalidatePostSyncQueries } from './showEntriesPostSync';

const availability = ['shows', 's1', 'class-availability'];
const judgeDays = ['shows', 's1', 'class-availability', 'judge-days'];
const waivers = ['shows', 's1', 'waivers'];
const entries = ['shows', 's1', 'entries'];

async function mount(client: QueryClient, queryKey: string[]) {
  const queryFn = vi.fn(async () => 'rows');
  const unsubscribe = new QueryObserver(client, {
    queryKey,
    queryFn,
    staleTime: Infinity,
  }).subscribe(() => undefined);
  await vi.waitFor(() => expect(client.getQueryData(queryKey)).toBe('rows'));
  queryFn.mockClear();
  return { queryFn, unsubscribe };
}

describe('invalidatePostSyncQueries and server-only show figures', () => {
  const client = new QueryClient();
  afterEach(() => {
    client.clear();
  });

  it('leaves figures read since the pass started, and still refreshes replica-backed reads', async () => {
    const passStartedAt = Date.now() - 1;
    const figures = [
      await mount(client, availability),
      await mount(client, judgeDays),
      await mount(client, waivers),
    ];
    const replica = await mount(client, entries);

    await invalidatePostSyncQueries(client, ['shows'], [], false, passStartedAt);

    for (const { queryFn } of figures) expect(queryFn).not.toHaveBeenCalled();
    expect(replica.queryFn).toHaveBeenCalledTimes(1);
    for (const { unsubscribe } of [...figures, replica]) unsubscribe();
  });

  it('refreshes a figure read before the pass started', async () => {
    const figure = await mount(client, availability);

    await invalidatePostSyncQueries(client, ['shows'], [], false, Date.now() + 1);

    expect(figure.queryFn).toHaveBeenCalledTimes(1);
    figure.unsubscribe();
  });

  it('refreshes every figure when the pass gives no start time (it uploaded something)', async () => {
    const figure = await mount(client, waivers);

    await invalidatePostSyncQueries(client, ['shows']);

    expect(figure.queryFn).toHaveBeenCalledTimes(1);
    figure.unsubscribe();
  });
});
