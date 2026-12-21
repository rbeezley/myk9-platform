import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countPersistedScores, PERSISTENCE_RETRY_DELAYS_MS } from './loadPersistence';

function rows(ids: readonly string[]): Response {
  return new Response(JSON.stringify(ids.map(id => ({ id }))), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function abortError(message = 'secret-transport-detail'): Error {
  return Object.assign(new Error(message), { name: 'AbortError' });
}

/** A clock that advances only when the code under test sleeps. */
function fakeClock() {
  let nowMs = 1_000;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => nowMs,
    sleep: async (milliseconds: number) => {
      sleeps.push(milliseconds);
      nowMs += milliseconds;
    },
  };
}

describe('persisted-score evidence', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('verifies every expected entry with one scoped read', async () => {
    const request = vi.fn().mockResolvedValue(rows(['entry-1', 'entry-2']));
    vi.stubGlobal('fetch', request);
    const clock = fakeClock();

    const result = await countPersistedScores(['entry-1', 'entry-2'], clock);

    expect(result.count).toBe(2);
    expect(result.failures).toEqual([]);
    expect(result.verification).toMatchObject({
      status: 'verified',
      expected: 2,
      observed: 2,
      missingEntryIds: [],
      attempts: [{ outcome: 'ok', status: 200, startedAfterMs: 0 }],
    });
    expect(request).toHaveBeenCalledOnce();
    const [url, options] = request.mock.calls[0];
    expect(new URL(url).searchParams.get('id')).toBe('in.(entry-1,entry-2)');
    expect(new URL(url).searchParams.get('is_scored')).toBe('eq.true');
    expect(new URL(url).searchParams.get('select')).toBe('id');
    expect(options.method).toBe('GET');
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a confirmed mismatch with the missing entries, not an unknown', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(rows(['entry-2'])));

    const result = await countPersistedScores(['entry-3', 'entry-1', 'entry-2'], fakeClock());

    expect(result.count).toBe(1);
    expect(result.failures).toEqual([]);
    expect(result.verification).toMatchObject({
      status: 'mismatch',
      expected: 3,
      observed: 1,
      missingEntryIds: ['entry-1', 'entry-3'],
    });
  });

  it('counts a duplicate scored id once', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(rows(['entry-1'])));
    const result = await countPersistedScores(['entry-1', 'entry-1'], fakeClock());
    expect(result.verification).toMatchObject({ status: 'verified', expected: 1, observed: 1 });
  });

  it('re-reads after a transport failure and keeps every attempt (Dec 19 Micro run)', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed secret-transport-detail'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(rows(['entry-1']));
    vi.stubGlobal('fetch', request);
    const clock = fakeClock();

    const result = await countPersistedScores(['entry-1'], clock);

    expect(request).toHaveBeenCalledTimes(3);
    expect(clock.sleeps).toEqual(PERSISTENCE_RETRY_DELAYS_MS.slice(0, 2));
    expect(result.count).toBe(1);
    expect(result.failures).toEqual([]);
    expect(result.verification.status).toBe('verified');
    expect(result.verification.attempts.map(attempt => attempt.outcome)).toEqual([
      'transport',
      'http',
      'ok',
    ]);
    expect(result.verification.attempts.map(attempt => attempt.startedAfterMs)).toEqual([
      0, 5_000, 20_000,
    ]);
    expect(JSON.stringify(result)).not.toContain('secret-transport-detail');
  });

  it('labels the harness read deadline as a timeout', async () => {
    // A signal that is already aborted stands in for the 15 s deadline firing.
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError()));

    const result = await countPersistedScores(['entry-1'], { ...fakeClock(), retryDelaysMs: [] });

    expect(result.failures).toEqual([{ kind: 'timeout', status: 0, entryCount: 1 }]);
    timeout.mockRestore();
  });

  it('stays incomplete after every bounded attempt fails, without inventing a count', async () => {
    // A real Node transport error; the SDK's own retry is off, so each attempt is one fetch.
    const request = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', request);
    const clock = fakeClock();

    const result = await countPersistedScores(['entry-1', 'entry-2'], clock);

    expect(request).toHaveBeenCalledTimes(PERSISTENCE_RETRY_DELAYS_MS.length + 1);
    expect(result.count).toBeNull();
    expect(result.failures).toEqual([{ kind: 'transport', status: 0, entryCount: 2 }]);
    expect(result.verification).toMatchObject({
      status: 'incomplete',
      expected: 2,
      observed: null,
      missingEntryIds: [],
    });
    expect(result.verification.attempts).toHaveLength(PERSISTENCE_RETRY_DELAYS_MS.length + 1);
  });

  it('does not retry a request the server will refuse again', async () => {
    const request = vi
      .fn()
      .mockResolvedValue(
        new Response('credential=secret-value https://private.example', { status: 400 })
      );
    vi.stubGlobal('fetch', request);

    const result = await countPersistedScores(['entry-1'], fakeClock());

    expect(request).toHaveBeenCalledOnce();
    expect(result.failures).toEqual([{ kind: 'http', status: 400, entryCount: 1 }]);
    expect(result.verification.status).toBe('incomplete');
    expect(JSON.stringify(result)).not.toContain('secret-value');
  });

  it('re-reads a 2xx whose body would not parse', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('<html>truncated', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(rows(['entry-1']));
    vi.stubGlobal('fetch', request);
    const result = await countPersistedScores(['entry-1'], fakeClock());
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.verification.status).toBe('verified');
    expect(JSON.stringify(result)).not.toContain('truncated');
  });

  it('refuses a set larger than one read can return, rather than read it short', async () => {
    const ids = Array.from({ length: 1_001 }, (_, index) => `entry-${index}`);
    await expect(countPersistedScores(ids, fakeClock())).rejects.toThrow('at most 1000');
  });

  it('does not convert a successful response without rows into a count', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    const result = await countPersistedScores(['entry-1'], { ...fakeClock(), retryDelaysMs: [] });
    expect(result.count).toBeNull();
    expect(result.failures).toEqual([{ kind: 'missing-count', status: 200, entryCount: 1 }]);
  });

  it('avoids a remote query when no scores were attempted', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const result = await countPersistedScores([]);
    expect(result.count).toBe(0);
    expect(result.verification).toMatchObject({ status: 'verified', expected: 0, attempts: [] });
    expect(request).not.toHaveBeenCalled();
  });
});
