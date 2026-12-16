import { describe, expect, it } from 'vitest';
import { getPremiumSportRules } from '..';

describe('registry premium sport rules (MYK9-3126)', () => {
  it('gives AKC the standing Scent Work rules, in a fixed order', () => {
    expect(getPremiumSportRules('AKC').map(rule => rule.label)).toEqual([
      'Eligible Dogs and Condition of the Dog',
      'Novice A and Novice B',
      'Moving Up and Entering the Wrong Class',
      'Check-In and Handler’s Briefing',
      'Warm-Up Area',
      'Posting of Results',
    ]);
  });

  it('names no clock time of a club, whose hours belong in its own Show Hours', () => {
    const text = getPremiumSportRules('AKC')
      .map(rule => rule.text)
      .join(' ');
    expect(text).not.toMatch(/\d{1,2}:\d{2}/);
    // The one number is the AKC's own 30-minute transfer notice, not a club's.
    expect(text.match(/\b\d+ minutes\b/g)).toEqual(['30 minutes']);
  });

  it('adds nothing for UKC or ASCA', () => {
    expect(getPremiumSportRules('UKC')).toEqual([]);
    expect(getPremiumSportRules('ASCA')).toEqual([]);
  });
});
