import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readPersistedAuthIsAnonymous,
  readPersistedAuthRingsideClaim,
  readPersistedAuthUserId,
} from './persistedAuthUserId';

describe('a browser that blocks storage (MYK9-3109)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads as no saved session instead of throwing', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    expect(readPersistedAuthUserId()).toBeNull();
    expect(readPersistedAuthIsAnonymous('user-1')).toBe(false);
    expect(readPersistedAuthRingsideClaim('user-1')).toBeUndefined();
  });
});
