import { describe, expect, it } from 'vitest';
import type { ClubVenueProfile, PremiumSupplemental } from '@/types/premium-types';
import type { GeneratedPremium } from '@/types/premium-types';
import { applyEditorCopyToPremium } from './premiumEditorCopy';
import { generatedPremiumSchema } from './premiumPublishSchema';
import { withFreshFacts } from './premiumDraftCache';
import { profileForShow, reconcileVenueSupplemental } from './venueProfileForShow';

const profile = (venueName: string): ClubVenueProfile => ({
  id: venueName,
  clubId: 'c1',
  venueName,
  vetClinicName: 'Vet',
  vetClinicAddress: null,
  vetClinicPhone: null,
  emergencyLine: null,
  hospitals: [],
  accommodations: [],
  campgrounds: [],
  directions: null,
  createdAt: '',
  updatedAt: '',
});

const supp = (key: string | null | undefined, vet: string): PremiumSupplemental => ({
  vetClinic: { name: vet, address: '', phone: '' },
  accommodations: [],
  venueProfileKey: key,
  coverImageUrl: null,
  hospitalityNotes: 'saved note',
  awardsDescription: null,
  additionalNotes: null,
});

describe('profileForShow (MYK9-3128)', () => {
  it('finds the profile by the Location the show editor saves', () => {
    const found = profileForShow([profile('Town Armory')], {
      venueName: undefined,
      location: 'town  armory',
    });
    expect(found?.venueName).toBe('Town Armory');
  });
  it('is null with no match', () => {
    expect(profileForShow([profile('Town Armory')], { location: 'Elsewhere' })).toBeNull();
  });
});

describe('reconcileVenueSupplemental (MYK9-3128)', () => {
  it('keeps the saved edits when the venue has not changed', () => {
    const saved = supp('a', 'Edited Vet');
    expect(reconcileVenueSupplemental(saved, supp('a', 'Profile Vet'))).toBe(saved);
  });
  it('takes the fresh vet and hotels, and keeps other saved edits, when the venue changed', () => {
    const out = reconcileVenueSupplemental(supp('a', 'Old Vet'), supp('b', 'New Vet'));
    expect(out.vetClinic?.name).toBe('New Vet');
    expect(out.venueProfileKey).toBe('b');
    expect(out.hospitalityNotes).toBe('saved note');
  });
  it('treats a premium saved before venue profiles as having no profile', () => {
    const saved = supp(undefined, 'Edited Vet');
    expect(reconcileVenueSupplemental(saved, supp(null, 'Template Vet'))).toBe(saved);
  });
});

describe('applyEditorCopyToPremium venue merge (MYK9-3128)', () => {
  it('replaces a saved premium vet when the fresh facts came from another venue', () => {
    const facts = { supplemental: supp('b', 'New Vet') } as unknown as GeneratedPremium;
    const out = applyEditorCopyToPremium(facts, {
      style: 'monogram',
      supplemental: supp('a', 'Old Vet'),
      narratives: { showHours: '', trialInformation: '' },
    });
    expect(out.supplemental.vetClinic?.name).toBe('New Vet');
  });
});

describe('premium publish schema (MYK9-3128)', () => {
  it('keeps the venue profile key on the supplemental', () => {
    const parsed = generatedPremiumSchema.shape.supplemental.parse(supp('a', 'Vet'));
    expect(parsed.venueProfileKey).toBe('a');
  });
});

describe('withFreshFacts venue merge (MYK9-3128)', () => {
  it('moves a restored draft to the new venue contacts and keeps its other text', () => {
    const fresh = {
      org: 'AKC',
      supplemental: supp('b', 'New Vet'),
      narratives: {},
    } as unknown as GeneratedPremium;
    const restored = {
      org: 'AKC',
      supplemental: supp('a', 'Old Vet'),
      narratives: { n: 1 },
    } as unknown as GeneratedPremium;
    const out = withFreshFacts(fresh, restored);
    expect(out.supplemental.vetClinic?.name).toBe('New Vet');
    expect(out.supplemental.hospitalityNotes).toBe('saved note');
  });
});
