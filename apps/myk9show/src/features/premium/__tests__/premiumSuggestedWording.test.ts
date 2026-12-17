import { describe, expect, it } from 'vitest';
import {
  SUGGESTED_AKC_AWARDS,
  SUGGESTED_AKC_NOTICES,
  SUGGESTED_ENTRY_LIMITS,
  SUGGESTED_LIMITS_BLANK,
  hasSuggestedEntryLimits,
  hasUnfilledLimitBlank,
  withSuggestedEntryLimits,
} from '../premiumSuggestedWording';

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

  it('does not promise a High in Trial award, and keeps equipment use apart from presence', () => {
    expect(SUGGESTED_AKC_AWARDS).not.toMatch(/is given for each difficulty level/);
    expect(SUGGESTED_AKC_NOTICES).toMatch(/may be used during the search/);
    expect(SUGGESTED_AKC_NOTICES).toMatch(/no odor-emitting collar may be worn or present/);
  });
});

describe('suggested entry-limit wording (MYK9-3129)', () => {
  it('follows the notes already written, or stands alone when there are none', () => {
    expect(withSuggestedEntryLimits(null)).toBe(SUGGESTED_ENTRY_LIMITS);
    expect(withSuggestedEntryLimits('  Crating is available.  ')).toBe(
      `Crating is available.\n\n${SUGGESTED_ENTRY_LIMITS}`
    );
  });

  it('notices when it has been added and when the Detective number is still the placeholder', () => {
    const added = withSuggestedEntryLimits(null);
    expect(hasSuggestedEntryLimits(added)).toBe(true);
    expect(hasUnfilledLimitBlank(added)).toBe(true);
    expect(hasUnfilledLimitBlank(added.replace(SUGGESTED_LIMITS_BLANK, '30'))).toBe(false);
    expect(hasSuggestedEntryLimits('Our own notes.')).toBe(false);
  });
});
