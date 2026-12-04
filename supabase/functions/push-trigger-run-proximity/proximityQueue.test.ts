// @vitest-environment node
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { describe, expect, it } from 'vitest';

import { DEFAULT_CLASS_NAME, fetchQueueAndClassName, isPaperClass } from './proximityQueue.ts';
import { pendingFromPlaces } from './runProximity.ts';

type Result = { data: unknown; error: { message: string } | null };

/**
 * A fake whose reads resolve only when the test says so, recording the order
 * each table or function was queried in.
 */
function deferredSupabase() {
  const issued: string[] = [];
  const rpcArgs: unknown[] = [];
  const resolvers = new Map<string, (result: Result) => void>();

  function query(name: string) {
    const pending = new Promise<Result>(resolve => resolvers.set(name, resolve));
    const builder: Record<string, unknown> = {
      then: (onFulfilled: (value: Result) => unknown, onRejected?: (reason: unknown) => unknown) =>
        pending.then(onFulfilled, onRejected),
    };
    for (const method of ['select', 'eq', 'is', 'single']) {
      builder[method] = () => builder;
    }
    return builder;
  }

  const client = {
    from(table: string) {
      issued.push(table);
      return query(table);
    },
    rpc(fn: string, args: unknown) {
      issued.push(fn);
      rpcArgs.push(args);
      return query(fn);
    },
  };
  return { client: client as unknown as SupabaseClient, issued, resolvers, rpcArgs };
}

const PLACES_FN = 'entry_queue_places_for_classes';

describe('fetchQueueAndClassName', () => {
  it('issues the entries, places and class-name reads before any resolves', async () => {
    const { client, issued, resolvers, rpcArgs } = deferredSupabase();

    const pending = fetchQueueAndClassName(client, 'class-1');

    // None has resolved yet, yet all three have been sent.
    expect(issued).toEqual(['entries', PLACES_FN, 'classes']);
    expect(rpcArgs).toEqual([{ p_class_ids: ['class-1'] }]);

    resolvers.get('classes')?.({ data: { name: 'Novice Interior' }, error: null });
    resolvers.get('entries')?.({ data: [{ id: 'e1' }], error: null });
    resolvers.get(PLACES_FN)?.({
      data: [{ entry_id: 'e1', place: 1, claim_state: 'live' }],
      error: null,
    });

    expect(await pending).toEqual({
      entryRows: [{ id: 'e1' }],
      entriesError: null,
      places: [{ entry_id: 'e1', place: 1, claim_state: 'live' }],
      placesError: null,
      className: 'Novice Interior',
      onPaper: false,
    });
  });

  it('returns the entries error untouched and falls back when the class name is missing', async () => {
    const { client, resolvers } = deferredSupabase();

    const pending = fetchQueueAndClassName(client, 'class-1');
    resolvers.get('classes')?.({ data: null, error: { message: 'no rows' } });
    resolvers.get('entries')?.({ data: null, error: { message: 'down' } });
    resolvers.get(PLACES_FN)?.({ data: [], error: null });

    expect(await pending).toEqual({
      entryRows: null,
      entriesError: { message: 'down' },
      places: [],
      placesError: null,
      className: DEFAULT_CLASS_NAME,
      onPaper: false,
    });
  });

  it('surfaces a places error with no places, so nothing can be sent (MYK9-2519)', async () => {
    const { client, resolvers } = deferredSupabase();

    const pending = fetchQueueAndClassName(client, 'class-1');
    resolvers.get('classes')?.({ data: { name: 'Novice' }, error: null });
    resolvers.get('entries')?.({ data: [{ id: 'e1' }], error: null });
    resolvers.get(PLACES_FN)?.({ data: null, error: { message: 'rpc down' } });

    const result = await pending;
    expect(result.placesError).toEqual({ message: 'rpc down' });
    expect(result.places).toEqual([]);
    expect(pendingFromPlaces([{ id: 'e1', dog_id: 'd1', armband: '1' }], result.places)).toEqual(
      []
    );
  });

  it('says a class is on paper by its own flag, else the show switch (MYK9-1970)', () => {
    expect(isPaperClass({ scores_on_paper: true })).toBe(true);
    expect(
      isPaperClass({ scores_on_paper: false, trial: { show: { uses_device_scoring: false } } })
    ).toBe(false);
    expect(
      isPaperClass({ scores_on_paper: null, trial: { show: { uses_device_scoring: false } } })
    ).toBe(true);
    expect(
      isPaperClass({ scores_on_paper: null, trial: { show: { uses_device_scoring: true } } })
    ).toBe(false);
    expect(isPaperClass(null)).toBe(false);
  });
});
