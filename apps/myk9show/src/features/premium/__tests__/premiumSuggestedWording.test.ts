import { describe, expect, it } from 'vitest';
import { SUGGESTED_AKC_AWARDS, SUGGESTED_AKC_NOTICES } from '../premiumSuggestedWording';

describe('suggested AKC premium wording (MYK9-3127)', () => {
  it('states the AKC ribbon colors from Chapter 6 Section 7', () => {
    expect(SUGGESTED_AKC_AWARDS).toContain('dark green qualifying ribbon');
    expect(SUGGESTED_AKC_AWARDS).toContain(
      'First Place blue, Second Place red, Third Place yellow, Fourth Place white'
    );
  });

  it('names no club hours or clock times, which belong to the club', () => {
    for (const text of [SUGGESTED_AKC_AWARDS, SUGGESTED_AKC_NOTICES]) {
      expect(text).not.toMatch(/\d{1,2}:\d{2}/);
      expect(text).not.toMatch(/\b\d+ minutes\b/);
    }
  });

  it('covers liability, collars and leashes, and spectators', () => {
    expect(SUGGESTED_AKC_NOTICES).toMatch(/responsible for any damage/);
    expect(SUGGESTED_AKC_NOTICES).toMatch(/collar or harness/);
    expect(SUGGESTED_AKC_NOTICES).toMatch(/no dogs are permitted/);
  });
});
