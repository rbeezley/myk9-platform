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

  it('names no club-specific time or deadline, which belong to the club’s own hours', () => {
    const text = getPremiumSportRules('AKC')
      .map(rule => rule.text)
      .join(' ');
    expect(text).not.toMatch(/\d{1,2}:\d{2}|\b\d+ minutes\b/);
  });

  it('adds nothing for UKC or ASCA', () => {
    expect(getPremiumSportRules('UKC')).toEqual([]);
    expect(getPremiumSportRules('ASCA')).toEqual([]);
  });
});
