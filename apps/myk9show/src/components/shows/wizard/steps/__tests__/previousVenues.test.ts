import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import { getPreviousVenues, venueLabel } from '../sections/previousVenues';

const show = (over: Partial<Show>): Show =>
  ({ id: 's', clubId: 'c1', location: '', startDate: '2026-01-01', ...over }) as Show;

describe('getPreviousVenues', () => {
  it('returns nothing without a club', () => {
    expect(getPreviousVenues([show({ location: 'A' })], undefined)).toEqual([]);
  });

  it('only uses the host club and dedupes, newest pin wins over older, pin filled from older when newest has none', () => {
    const venues = getPreviousVenues(
      [
        show({
          id: '1',
          location: 'Expo Hall\n1 Main St',
          startDate: '2025-01-01',
          latitude: 1,
          longitude: 2,
        }),
        show({ id: '2', location: ' expo  hall\n1 main st ', startDate: '2026-01-01' }),
        show({ id: '3', location: 'Other', clubId: 'c2' }),
        show({ id: '4', location: '   ' }),
        show({ id: '5', location: 'Barn', startDate: '2024-01-01', latitude: 5, longitude: 6 }),
      ],
      'c1'
    );
    expect(venues).toEqual([
      { location: 'expo  hall\n1 main st', latitude: 1, longitude: 2 },
      { location: 'Barn', latitude: 5, longitude: 6 },
    ]);
  });

  it('labels name and address', () => {
    expect(venueLabel('Expo\n1 Main\nTopeka')).toBe('Expo (1 Main, Topeka)');
    expect(venueLabel('Barn')).toBe('Barn');
  });
});
