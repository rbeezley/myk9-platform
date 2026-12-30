import { describe, expect, it } from 'vitest';
import { isQuotaExceededError } from './quota-eviction';

/** Build a DOMException-like error without depending on the runtime's DOMException. */
function domError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

describe('isQuotaExceededError', () => {
  it('matches a direct QuotaExceededError', () => {
    expect(isQuotaExceededError(domError('QuotaExceededError', 'quota'))).toBe(true);
  });

  it('matches the idb aborted-transaction shape (AbortError: QuotaExceededError)', () => {
    // This is the exact production signature: name AbortError, message names the quota error.
    expect(isQuotaExceededError(domError('AbortError', 'QuotaExceededError'))).toBe(true);
  });

  it('matches legacy Firefox numeric codes', () => {
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: 1014 })).toBe(true);
  });

  it('does NOT match an unrelated AbortError (genuine cancellation)', () => {
    expect(isQuotaExceededError(domError('AbortError', 'The user aborted a request'))).toBe(false);
  });

  it('does NOT match arbitrary errors, null, or primitives', () => {
    expect(isQuotaExceededError(new Error('boom'))).toBe(false);
    expect(isQuotaExceededError(null)).toBe(false);
    expect(isQuotaExceededError('QuotaExceededError')).toBe(false);
    expect(isQuotaExceededError(undefined)).toBe(false);
  });
});
