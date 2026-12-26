import { describe, expect, it } from 'vitest';
import { venueDraftProblem } from '../venueContacts';

const base = {
  venueName: 'Heartland Park',
  vetClinicName: null,
  vetClinicAddress: null,
  vetClinicPhone: null,
  emergencyLine: null,
  directions: null,
  hospitals: [],
  accommodations: [],
  campgrounds: [],
  restaurants: [],
};

describe('venueDraftProblem (MYK9-3128)', () => {
  it('accepts a venue within the limits', () => {
    expect(venueDraftProblem(base)).toBeNull();
  });
  it('names the field whose text is too long', () => {
    expect(venueDraftProblem({ ...base, directions: 'x'.repeat(4001) })).toBe(
      'Directions is 1 characters too long (the limit is 4000).'
    );
  });
  it('names the list with more than 20 rows', () => {
    const rows = Array.from({ length: 21 }, () => ({ name: 'Inn', address: '', phone: '' }));
    expect(venueDraftProblem({ ...base, accommodations: rows })).toBe(
      'Keep hotels to 20 or fewer.'
    );
  });
});
