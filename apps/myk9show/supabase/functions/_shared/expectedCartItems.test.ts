// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cartMatchesScreen, parseExpectedItemIds } from './expectedCartItems';

describe('parseExpectedItemIds (MYK9-2340)', () => {
  it('skips the check when the field is absent or null (an older app)', () => {
    expect(parseExpectedItemIds(undefined)).toEqual({ ok: true, ids: null });
    expect(parseExpectedItemIds(null)).toEqual({ ok: true, ids: null });
  });

  it('accepts a list of ids, including an empty one', () => {
    expect(parseExpectedItemIds(['a', 'b'])).toEqual({ ok: true, ids: ['a', 'b'] });
    expect(parseExpectedItemIds([])).toEqual({ ok: true, ids: [] });
  });

  it.each(['a,b', [1], [''], [null], { a: 1 }, Array.from({ length: 501 }, (_, i) => `${i}`)])(
    'refuses a malformed list %#',
    value => {
      expect(parseExpectedItemIds(value)).toEqual({
        ok: false,
        error: 'Invalid expected_item_ids',
      });
    }
  );
});

describe('cartMatchesScreen (MYK9-2340)', () => {
  it('matches the same lines in any order', () => {
    expect(cartMatchesScreen(['a', 'b'], ['b', 'a'])).toBe(true);
  });

  it('refuses a line missing from the cart (removed in another tab)', () => {
    expect(cartMatchesScreen(['a', 'b'], ['a'])).toBe(false);
  });

  it('refuses an extra line in the cart (added in another tab)', () => {
    expect(cartMatchesScreen(['a'], ['a', 'b'])).toBe(false);
  });

  it('refuses a swapped line of the same count', () => {
    expect(cartMatchesScreen(['a', 'b'], ['a', 'c'])).toBe(false);
  });
});
