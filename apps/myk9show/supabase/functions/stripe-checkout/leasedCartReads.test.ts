import { describe, expect, it, vi } from 'vitest';
import { settled, startLeasedCartReads } from './leasedCartReads';

type Answer<T> = { data: T | null; error: unknown };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('startLeasedCartReads (MYK9-3892)', () => {
  it('sends every read before any answer arrives', () => {
    const show = deferred<Answer<{ club_id: string | null }>>();
    const starters = {
      waivers: vi.fn(() => new Promise<Answer<string[]>>(() => {})),
      feeRow: vi.fn(() => new Promise<Answer<object>>(() => {})),
      show: vi.fn(() => show.promise),
      clubAccount: vi.fn(() => new Promise<Answer<object>>(() => {})),
      classAvailability: vi.fn(() => new Promise<Answer<object[]>>(() => {})),
    };

    const reads = startLeasedCartReads(starters);

    expect(starters.waivers).toHaveBeenCalledTimes(1);
    expect(starters.feeRow).toHaveBeenCalledTimes(1);
    expect(starters.show).toHaveBeenCalledTimes(1);
    expect(starters.classAvailability).toHaveBeenCalledTimes(1);
    expect(starters.clubAccount).not.toHaveBeenCalled();
    expect(reads.classAvailability).not.toBeNull();
  });

  it('reads the club account for the club the show names, once the show is read', async () => {
    const clubAccount = vi.fn(async () => ({ data: { payouts_enabled: true }, error: null }));
    const reads = startLeasedCartReads({
      waivers: async () => ({ data: [], error: null }),
      feeRow: async () => ({ data: null, error: null }),
      show: async () => ({ data: { club_id: 'club-1' }, error: null }),
      clubAccount,
      classAvailability: null,
    });

    await expect(reads.clubAccount).resolves.toEqual({
      data: { payouts_enabled: true },
      error: null,
    });
    expect(clubAccount).toHaveBeenCalledWith('club-1');
    expect(reads.classAvailability).toBeNull();
  });

  it('skips the club account read when the show names no club or was not read', async () => {
    for (const show of [
      { data: { club_id: null }, error: null },
      { data: null, error: { message: 'boom' } },
    ]) {
      const clubAccount = vi.fn(async () => ({ data: null, error: null }));
      const reads = startLeasedCartReads({
        waivers: async () => ({ data: [], error: null }),
        feeRow: async () => ({ data: null, error: null }),
        show: async () => show,
        clubAccount,
        classAvailability: null,
      });

      await expect(reads.clubAccount).resolves.toEqual({ data: null, error: null });
      expect(clubAccount).not.toHaveBeenCalled();
    }
  });

  it('turns a read that throws into an error answer, so its gate fails closed', async () => {
    const failure = new Error('network down');
    const reads = startLeasedCartReads({
      waivers: () => Promise.reject(failure),
      feeRow: () => Promise.reject(failure),
      show: () => Promise.reject(failure),
      clubAccount: async () => ({ data: null, error: null }),
      classAvailability: () => Promise.reject(failure),
    });

    await expect(reads.waivers).resolves.toEqual({ data: null, error: failure });
    await expect(reads.feeRow).resolves.toEqual({ data: null, error: failure });
    await expect(reads.show).resolves.toEqual({ data: null, error: failure });
    await expect(reads.clubAccount).resolves.toEqual({ data: null, error: null });
    await expect(reads.classAvailability).resolves.toEqual({ data: null, error: failure });
  });
});

describe('settled', () => {
  it('passes an answer through unchanged', async () => {
    const answer = { data: [1], error: null };
    await expect(settled(Promise.resolve(answer))).resolves.toBe(answer);
  });

  it('never leaves a rejection unobserved when nobody awaits it', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      settled(Promise.reject(new Error('ignored')));
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
