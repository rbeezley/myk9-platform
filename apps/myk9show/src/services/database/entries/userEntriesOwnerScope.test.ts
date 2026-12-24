import { beforeEach, describe, expect, it, vi } from 'vitest';

const { dogsRead, calls } = vi.hoisted(() => ({
  dogsRead: {
    current: {
      data: [] as { person_id: string; dog_id: string | null }[] | null,
      error: null as unknown,
      throws: false,
    },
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
const rows = (...dogIds: (string | null)[]) =>
  dogIds.map(dog_id => ({ person_id: 'person-1', dog_id }));

describe('buildOwnEntryPrefilter (MYK9-3261)', () => {
  beforeEach(() => {
    dogsRead.current = { data: rows(null), error: null, throws: false };
    Object.values(calls).forEach(fn => fn.mockClear());
  });

  it('asks the owned-dog function, one past the cap, under the read deadline', async () => {
    await buildOwnEntryPrefilter(signal);
    expect(calls.rpc).toHaveBeenCalledWith('get_my_owned_dog_ids');
    expect(calls.limit).toHaveBeenCalledWith(151);
    expect(calls.abortSignal).toHaveBeenCalledTimes(1);
  });

  it('pushes the server-resolved person and owned dog ids down to the entries columns', async () => {
    dogsRead.current.data = rows('dog-1', 'dog-2');
    expect(await buildOwnEntryPrefilter(signal)).toBe(
      'handler_id.eq.person-1,dog_id.in.(dog-1,dog-2)'
    );
  });

  it('keeps only the handler arm for a person the server says owns no dogs', async () => {
    expect(await buildOwnEntryPrefilter(signal)).toBe('handler_id.eq.person-1');
  });

  it('falls back to the unfiltered read when the lookup fails, is empty or throws', async () => {
    dogsRead.current.error = { message: 'boom' };
    expect(await buildOwnEntryPrefilter(signal)).toBeNull();
    dogsRead.current = { data: null, error: null, throws: false };
    expect(await buildOwnEntryPrefilter(signal)).toBeNull();
    dogsRead.current = { data: [], error: null, throws: false };
    expect(await buildOwnEntryPrefilter(signal)).toBeNull();
    dogsRead.current = { data: null, error: null, throws: true };
    expect(await buildOwnEntryPrefilter(signal)).toBeNull();
  });

  it('falls back when the dog list is too long for a URL', async () => {
    dogsRead.current.data = rows(...Array.from({ length: 151 }, (_, i) => `d${i}`));
    expect(await buildOwnEntryPrefilter(signal)).toBeNull();
  });

  it('still narrows the read on an iPad with neither AbortSignal helper (MYK9-3540)', async () => {
    const names = ['timeout', 'any'] as const;
    const originals = names.map(name => Object.getOwnPropertyDescriptor(AbortSignal, name));
    names.forEach(name =>
      Object.defineProperty(AbortSignal, name, { configurable: true, value: undefined })
    );
    try {
      expect(await buildOwnEntryPrefilter(signal)).toBe('handler_id.eq.person-1');
    } finally {
      names.forEach((name, i) => {
        const original = originals[i];
        if (original) Object.defineProperty(AbortSignal, name, original);
      });
    }
  });
});
