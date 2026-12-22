import { describe, expect, it } from 'vitest';
import { deriveShowCode } from '../utils/showCode';

// The entry blank prints this code; the landing page no longer does.
describe('deriveShowCode', () => {
  it('joins club initials, the year and two show initials', () => {
    expect(
      deriveShowCode('Bexar County Kennel Club', 'Spring Scent Work Trial', '2026-06-12')
    ).toBe('BCKC.2026.SS');
  });
});
