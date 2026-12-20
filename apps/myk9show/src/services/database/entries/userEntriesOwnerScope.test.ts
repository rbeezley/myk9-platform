import { beforeEach, describe, expect, it, vi } from 'vitest';

const { dogsRead, calls } = vi.hoisted(() => ({
  dogsRead: {
    current: { data: [] as string[] | null, error: null as unknown, throws: false },
  },
  calls: { rpc: vi.fn(), limit: vi.fn(), abortSignal: vi.fn() },
}));

vi.mock('../supabaseClient', () => {
  const query = {
    limit: (n: number) => {
      calls.limit(n);
      return query;
    },
    abortSignal: (signal: AbortSignal) => {
      calls.abortSignal(signal);
      if (dogsRead.current.throws) return Promise.reject(new Error('Failed to fetch'));
      return Promise.resolve({ data: dogsRead.current.data, error: dogsRead.current.error });
    },
  };
  return {
    supabase: {
      rpc: (name: string) => {
        calls.rpc(name);
        return query;
      },
    },
  };
});

import { buildOwnEntryPrefilter } from './userEntriesOwnerScope';

const signal = new AbortController().signal;

describe('buildOwnEntryPrefilter (MYK9-3261)', () => {
  beforeEach(() => {
    dogsRead.current = { data: [], error: null, throws: false };
    Object.values(calls).forEach(fn => fn.mockClear());
  });

  it('asks the owned-dog function, one past the cap, under the read deadline', async () => {
    await buildOwnEntryPrefilter('person-1', signal);
    expect(calls.rpc).toHaveBeenCalledWith('get_my_owned_dog_ids');
    expect(calls.limit).toHaveBeenCalledWith(151);
    expect(calls.abortSignal).toHaveBeenCalledTimes(1);
  });

  it('pushes handler and owned dog ids down to the entries columns', async () => {
    dogsRead.current.data = ['dog-1', 'dog-2'];
    expect(await buildOwnEntryPrefilter('person-1', signal)).toBe(
      'handler_id.eq.person-1,dog_id.in.(dog-1,dog-2)'
    );
  });

  it('keeps only the handler arm for a person the server says owns no dogs', async () => {
    expect(await buildOwnEntryPrefilter('person-1', signal)).toBe('handler_id.eq.person-1');
  });

  it('falls back to the unfiltered read when the dog read fails, is empty-handed or throws', async () => {
    dogsRead.current.error = { message: 'boom' };
    expect(await buildOwnEntryPrefilter('person-1', signal)).toBeNull();
    dogsRead.current = { data: null, error: null, throws: false };
    expect(await buildOwnEntryPrefilter('person-1', signal)).toBeNull();
    dogsRead.current = { data: null, error: null, throws: true };
    expect(await buildOwnEntryPrefilter('person-1', signal)).toBeNull();
  });

  it('falls back when the dog list is too long for a URL', async () => {
    dogsRead.current.data = Array.from({ length: 151 }, (_, i) => `d${i}`);
    expect(await buildOwnEntryPrefilter('person-1', signal)).toBeNull();
  });

  it('falls back without a person id', async () => {
    expect(await buildOwnEntryPrefilter('', signal)).toBeNull();
  });
});
