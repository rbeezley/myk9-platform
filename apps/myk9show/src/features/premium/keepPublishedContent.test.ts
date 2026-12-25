import { describe, expect, it } from 'vitest';
import type { ShowExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import type { GeneratedPremium } from '@/types/premium-types';
import { keepPublishedContent } from './keepPublishedContent';

const facts = {
  org: 'AKC',
  style: 'heritage',
  supplemental: { coverImageUrl: 'template.jpg', venueInfo: null },
  narratives: { showHours: 'Fresh.' },
} as unknown as GeneratedPremium;

const published = {
  org: 'AKC',
  style: 'headline',
  supplemental: { coverImageUrl: 'mine.jpg' },
} as unknown as ShowExperienceSnapshot;

describe('keepPublishedContent (MYK9-3405)', () => {
  it('keeps the published cover when only the style changes', () => {
    const premium = keepPublishedContent(facts, published, 'heritage');
    expect(premium.supplemental.coverImageUrl).toBe('mine.jpg');
    expect(premium.style).toBe('heritage');
    expect(premium.narratives).toBe(facts.narratives);
  });

  it.each([
    ['nothing was published', null],
    ['it was built for another organization', { ...published, org: 'UKC' }],
  ])('uses the fresh content when %s', (_, snapshot) => {
    const premium = keepPublishedContent(facts, snapshot, 'poster');
    expect(premium.supplemental.coverImageUrl).toBe('template.jpg');
    expect(premium.style).toBe('poster');
  });
});
