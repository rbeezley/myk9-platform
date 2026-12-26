import { describe, expect, it } from 'vitest';
import {
  matchVenueProfileKey,
  resolveVenueInfo,
  resolveVenueSupplemental,
  venueKey,
} from './venueProfile';

const template = {
  vet_clinic_name: 'Club Vet',
  vet_clinic_address: '1 Club Rd',
  vet_clinic_phone: '555-0001',
  accommodations: [{ name: 'Club Inn', address: '2 Club Rd', phone: '555-0002' }],
};

describe('venueKey (MYK9-3128)', () => {
  it('ignores case, outer spaces and runs of spaces, like the stored venue_key', () => {
    expect(venueKey('  Heartland   PARK ')).toBe('heartland park');
  });

  it('is null for no venue, so no profile is looked up', () => {
    expect(venueKey(null)).toBeNull();
    expect(venueKey('   ')).toBeNull();
  });
});

describe('resolveVenueSupplemental (MYK9-3128)', () => {
  it('prints the venue profile vet and hotels when it has them', () => {
    const result = resolveVenueSupplemental(template, {
      vet_clinic_name: 'Venue Vet',
      vet_clinic_address: '9 Venue Way',
      vet_clinic_phone: '555-0009',
      accommodations: [{ name: 'Venue Lodge', address: '3 Venue Way', phone: '555-0003' }],
    });
    expect(result.vetClinic).toEqual({
      name: 'Venue Vet',
      address: '9 Venue Way',
      phone: '555-0009',
    });
    expect(result.accommodations).toEqual([
      { name: 'Venue Lodge', address: '3 Venue Way', phone: '555-0003' },
    ]);
  });

  it('falls back to the club template where the venue has no profile', () => {
    const result = resolveVenueSupplemental(template, null);
    expect(result.vetClinic).toEqual({ name: 'Club Vet', address: '1 Club Rd', phone: '555-0001' });
    expect(result.accommodations).toEqual(template.accommodations);
  });

  it('takes hotels from the template when the profile only has a vet, and vice versa', () => {
    const vetOnly = resolveVenueSupplemental(template, { vet_clinic_name: 'Venue Vet' });
    expect(vetOnly.vetClinic?.name).toBe('Venue Vet');
    expect(vetOnly.accommodations).toEqual(template.accommodations);
    const hotelsOnly = resolveVenueSupplemental(template, {
      accommodations: [{ name: 'Venue Lodge' }],
    });
    expect(hotelsOnly.vetClinic?.name).toBe('Club Vet');
    expect(hotelsOnly.accommodations).toEqual([{ name: 'Venue Lodge', address: '', phone: '' }]);
  });

  it('prints no vet and no hotels when neither place has any', () => {
    expect(resolveVenueSupplemental(null, null)).toEqual({ vetClinic: null, accommodations: [] });
  });
});

describe('matchVenueProfileKey (MYK9-3128)', () => {
  const keys = ['heartland park', 'town armory'];
  it('matches the Location first', () => {
    expect(
      matchVenueProfileKey(keys, { venueName: 'Heartland Park', location: 'Town Armory' })
    ).toBe('town armory');
  });
  it('matches the Location the show editor saves when there is no venue name', () => {
    expect(matchVenueProfileKey(keys, { venueName: null, location: ' Town  Armory ' })).toBe(
      'town armory'
    );
  });
  it('does not fall back to the old venue name when the Location has no profile', () => {
    expect(
      matchVenueProfileKey(keys, { venueName: 'Heartland Park', location: 'Elsewhere' })
    ).toBeNull();
  });
  it('uses the saved venue name when the Location is blank', () => {
    expect(matchVenueProfileKey(keys, { venueName: 'Heartland Park', location: '  ' })).toBe(
      'heartland park'
    );
  });
  it('matches the venue name on the first line of a Location that continues with an address', () => {
    expect(matchVenueProfileKey(keys, { location: 'Town Armory\n123 Main St' })).toBe(
      'town armory'
    );
  });
  it('ignores leading blank lines in the Location', () => {
    expect(matchVenueProfileKey(keys, { location: '\n  Town Armory\n123 Main St' })).toBe(
      'town armory'
    );
  });
  it('is null when neither name has a profile', () => {
    expect(matchVenueProfileKey(keys, { venueName: 'Elsewhere', location: null })).toBeNull();
  });
});

describe('resolveVenueInfo (MYK9-3128)', () => {
  it('is null with no profile or when the profile has none of the extra facts', () => {
    expect(resolveVenueInfo(null)).toBeNull();
    expect(resolveVenueInfo({ hospitals: [], campgrounds: [], emergency_line: '  ' })).toBeNull();
  });
  it('carries hospitals, campgrounds, the emergency line and directions from the profile', () => {
    expect(
      resolveVenueInfo({
        emergency_line: ' 555-0199 ',
        hospitals: [{ name: 'ER', address: '1 St', phone: '555-0150' }],
        campgrounds: [{ name: 'Camp' }],
        directions: 'North 2 miles',
      })
    ).toEqual({
      emergencyLine: '555-0199',
      hospitals: [{ name: 'ER', address: '1 St', phone: '555-0150' }],
      campgrounds: [{ name: 'Camp', address: '', phone: '' }],
      restaurants: [],
      directions: 'North 2 miles',
    });
  });
  it('keeps a profile whose only extra fact is a place to eat (MYK9-3483)', () => {
    expect(resolveVenueInfo({ restaurants: [{ name: 'Diner' }] })?.restaurants).toEqual([
      { name: 'Diner', address: '', phone: '' },
    ]);
  });
});
