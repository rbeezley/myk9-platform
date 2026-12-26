import { describe, expect, it } from 'vitest';
import type { ClubVenueProfile } from '@/types/premium-types';
import { profileForShow } from './venueProfileForShow';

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
  restaurants: [],
  directions: null,
  createdAt: '',
  updatedAt: '',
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
