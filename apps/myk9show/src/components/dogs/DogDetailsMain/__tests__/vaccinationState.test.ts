import { describe, expect, it } from 'vitest';
import type { VaccinationRecord } from '@/types/health';
import { latestByVaccine, vaccinationState } from '../vaccinationState';

const NOW = new Date(2026, 11, 22, 23, 30);

describe('vaccinationState', () => {
  it.each([
    ['2026-12-21', 'Expired'],
    ['2026-12-22', 'Expiring soon'],
    ['2027-01-21', 'Expiring soon'],
    ['2027-01-22', 'Current'],
  ])('%s reads as %s on Dec 22', (date, state) => {
    expect(vaccinationState(date, NOW)).toBe(state);
  });
});

describe('latestByVaccine', () => {
  it('keeps only the newest shot of each vaccine', () => {
    const record = (id: string, vaccine_name: string, expiration_date: string) =>
      ({
        id,
        vaccine_name,
        expiration_date,
        date_given: id === 'new' ? '2026-03-01' : '2025-01-01',
      }) as VaccinationRecord;

    expect(
      latestByVaccine([
        record('old', 'Rabies', '2025-03-01'),
        record('new', 'rabies ', '2027-03-01'),
        record('dhpp', 'DHPP', '2027-06-01'),
      ]).map(r => r.id)
    ).toEqual(['dhpp', 'new']);
  });

  it('lets a later shot replace an older one that has no expiry date', () => {
    const shot = (id: string, date_given: string, expiration_date?: string) =>
      ({ id, vaccine_name: 'Rabies', date_given, expiration_date }) as VaccinationRecord;

    expect(
      latestByVaccine([shot('old', '2023-01-05'), shot('new', '2026-12-01', '2027-12-01')]).map(
        r => r.id
      )
    ).toEqual(['new']);
  });
});
