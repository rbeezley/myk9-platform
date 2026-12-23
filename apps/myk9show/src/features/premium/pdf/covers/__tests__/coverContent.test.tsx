import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { generatedPremium } from '../../../__tests__/fixtures/generatedPremium';
import type { GeneratedPremium } from '../../../../../types/premium-types';
import { HeroCover } from '../../HeroCover';
import { coverPhoto } from '../coverFacts';
import type { CoverContext } from '../coverContext';

const photoFor = (coverImageUrl: string | null) =>
  coverPhoto({ data: { supplemental: { coverImageUrl } } } as unknown as CoverContext);

describe('cover photo', () => {
  it('takes what the PDF can draw', () => {
    expect(photoFor('data:image/png;base64,AA')).toBe('data:image/png;base64,AA');
    expect(photoFor('https://example.org/dog.jpg')).toBe('https://example.org/dog.jpg');
  });

  it('refuses WebP, which would leave an empty panel', () => {
    expect(photoFor('data:image/webp;base64,AA')).toBeNull();
    expect(photoFor('https://example.org/dog.webp?v=2')).toBeNull();
    expect(photoFor(null)).toBeNull();
  });
});

// The cover alone, so a title repeated in a running header cannot stand in for it.
describe.each(['poster', 'magazine'] as const)('%s cover', style => {
  it('prints the show name once', () => {
    const premium: GeneratedPremium = { ...generatedPremium(), style };
    render(<HeroCover data={premium} />);
    expect(screen.getAllByText(premium.show.name)).toHaveLength(1);
  });
});
