import { describe, expect, it } from 'vitest';
import {
  SUGGESTED_AKC_AWARDS,
  SUGGESTED_AKC_NOTICES,
  hasSuggestedEntryLimits,
  appendSuggestedWording,
  parseDetectiveTeams,
  suggestedEntryLimits,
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
    expect(appendSuggestedWording(null, 'A.')).toBe('A.');
    expect(appendSuggestedWording('  Crating is available.  ', 'A.')).toBe(
      'Crating is available.\n\nA.'
    );
  });

  it('names the typed Detective number, singular for one team', () => {
    expect(suggestedEntryLimits(30)).toBe(
      'Judging is limited to 8 hours per judge per day. The Detective class is limited to 30 teams per day.'
    );
    expect(suggestedEntryLimits(1)).toContain('limited to 1 team per day');
  });

  it('notices when it has been added', () => {
    expect(hasSuggestedEntryLimits(suggestedEntryLimits(12))).toBe(true);
    expect(hasSuggestedEntryLimits('Our own notes.')).toBe(false);
    expect(hasSuggestedEntryLimits(null)).toBe(false);
  });

  it('accepts only a whole number of one or more', () => {
    expect(parseDetectiveTeams('12')).toBe(12);
    expect(parseDetectiveTeams(' 7 ')).toBe(7);
    for (const bad of ['', '0', 'abc', '12345', '1.5', '-3']) {
      expect(parseDetectiveTeams(bad)).toBeNull();
    }
  });
});
