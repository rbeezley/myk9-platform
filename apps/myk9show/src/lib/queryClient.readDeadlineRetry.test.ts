import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDeadlineReason } from '@/services/database/readDeadlineFetch';
import {
  createAppQueryClient,
  READ_DEADLINE_RETRIES,
  READ_DEADLINE_RETRY_BASE_MS,
  READ_DEADLINE_RETRY_JITTER_MS,
  SERVER_ERROR_RETRIES,
  SERVER_ERROR_RETRY_BASE_MS,
  SERVER_ERROR_RETRY_JITTER_MS,
} from './queryClient';

type RetryFn = (failureCount: number, error: unknown) => boolean;
type RetryDelayFn = (attemptIndex: number, error: unknown) => number;

function retryOptions() {
  const queries = createAppQueryClient().getDefaultOptions().queries ?? {};
  return { retry: queries.retry as RetryFn, retryDelay: queries.retryDelay as RetryDelayFn };
}

/**
 * MYK9-1374: a read the 30 s Supabase deadline aborted is still running on the
 * server, so the query layer retries it once, later, instead of twice at once.
 */
describe('query retries after a read-deadline timeout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retries a server error once, between 3 and 6 seconds later (MYK9-3016)', () => {
    const { retry, retryDelay } = retryOptions();
    for (const status of [500, 503, 504, 520, 525]) {
      const serverError = Object.assign(new Error('Server error'), { status });
      expect(retry(0, serverError)).toBe(true);
      expect(retry(SERVER_ERROR_RETRIES, serverError)).toBe(false);
      const delay = retryDelay(0, serverError);
      expect(delay).toBeGreaterThanOrEqual(SERVER_ERROR_RETRY_BASE_MS);
      expect(delay).toBeLessThan(SERVER_ERROR_RETRY_BASE_MS + SERVER_ERROR_RETRY_JITTER_MS);
    }
    expect(SERVER_ERROR_RETRIES).toBe(1);
  });

  it('retries a transport failure with no status the same slow way', () => {
    const { retry, retryDelay } = retryOptions();
    const offline = new TypeError('Failed to fetch');
    expect(retry(0, offline)).toBe(true);
    expect(retry(1, offline)).toBe(false);
    expect(retryDelay(0, offline)).toBeGreaterThanOrEqual(SERVER_ERROR_RETRY_BASE_MS);
  });

  it('spreads a server-error retry with jitter so devices do not retry in step', () => {
    const { retryDelay } = retryOptions();
    const serverError = Object.assign(new Error('Gateway Timeout'), { status: 504 });
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999);
    expect(retryDelay(0, serverError)).toBe(SERVER_ERROR_RETRY_BASE_MS);
    expect(retryDelay(0, serverError)).toBe(
      SERVER_ERROR_RETRY_BASE_MS + Math.floor(0.999 * SERVER_ERROR_RETRY_JITTER_MS)
    );
  });

  it('retries a deadline timeout once, between 10 and 15 seconds later', () => {
    const { retry, retryDelay } = retryOptions();
    const timeout = readDeadlineReason();
    const rethrown = new Error(`TimeoutError: ${timeout.message}`);
    for (const error of [timeout, rethrown]) {
      expect(retry(0, error)).toBe(true);
      expect(retry(READ_DEADLINE_RETRIES, error)).toBe(false);
      const delay = retryDelay(0, error);
      expect(delay).toBeGreaterThanOrEqual(READ_DEADLINE_RETRY_BASE_MS);
      expect(delay).toBeLessThan(READ_DEADLINE_RETRY_BASE_MS + READ_DEADLINE_RETRY_JITTER_MS);
    }
    expect(READ_DEADLINE_RETRIES).toBe(1);
  });

  it('spreads the retry with jitter so a page of queries does not retry in step', () => {
    const { retryDelay } = retryOptions();
    const timeout = readDeadlineReason();
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999);
    expect(retryDelay(0, timeout)).toBe(READ_DEADLINE_RETRY_BASE_MS);
    expect(retryDelay(0, timeout)).toBe(
      READ_DEADLINE_RETRY_BASE_MS + Math.floor(0.999 * READ_DEADLINE_RETRY_JITTER_MS)
    );
  });

  it('still refuses to retry a 4xx, deadline or not', () => {
    const { retry } = retryOptions();
    expect(retry(0, Object.assign(new Error('Forbidden'), { status: 403 }))).toBe(false);
    expect(retry(0, Object.assign(new Error('Not found'), { status: 404 }))).toBe(false);
  });
});
