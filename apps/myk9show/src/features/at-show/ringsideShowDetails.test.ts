import { describe, it, expect } from 'vitest';
import { formatShowDates, formatShowPlace, ringsideShowDetailLine } from './ringsideShowDetails';

describe('ringsideShowDetails', () => {
  it('puts city and state before the venue', () => {
    expect(formatShowPlace({ city: 'Tulsa', state: 'OK', venueName: 'Expo Square' })).toBe(
      'Tulsa, OK · Expo Square'
    );
  });

  it('skips missing and blank parts', () => {
    expect(formatShowPlace({ city: 'Tulsa', state: null, venueName: ' ' })).toBe('Tulsa');
    expect(formatShowPlace({ venueName: 'Expo Square' })).toBe('Expo Square');
    expect(formatShowPlace({})).toBe('');
  });

  it('formats a same-month range, a single day and a cross-month range without a year', () => {
    expect(formatShowDates({ startDate: '2027-06-14', endDate: '2027-06-15' })).toBe('June 14–15');
    expect(formatShowDates({ startDate: '2027-06-14', endDate: '2027-06-14' })).toBe('June 14');
    expect(formatShowDates({ startDate: '2027-06-30', endDate: '2027-07-02' })).toBe(
      'June 30 – July 2'
    );
    expect(formatShowDates({ startDate: null, endDate: null })).toBe('');
  });

  it('shows place only for a live show and dates then place for an upcoming one', () => {
    const base = {
      showId: 's',
      showName: 'X',
      city: 'Topeka',
      state: 'KS',
      startDate: '2027-06-14',
      endDate: '2027-06-15',
    };
    expect(ringsideShowDetailLine({ ...base, phase: 'live' })).toBe('Topeka, KS');
    expect(ringsideShowDetailLine({ ...base, phase: 'upcoming' })).toBe('June 14–15 · Topeka, KS');
    expect(ringsideShowDetailLine({ showId: 's', showName: 'X', phase: 'upcoming' })).toBe('');
  });
});
