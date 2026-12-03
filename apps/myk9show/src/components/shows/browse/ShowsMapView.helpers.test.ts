import { describe, expect, it } from 'vitest';
import {
  bestMarkerStatus,
  groupShowsByVenue,
  pinAccessibleName,
  type LocatedShow,
} from './ShowsMapView.helpers';
import type { ShowMarkerStatus } from '@/features/maps/markerStatus';
import type { EnhancedShow } from '@/hooks/useBrowseShowsData';

function located(
  id: string,
  opts: {
    lat?: number;
    lng?: number;
    status?: ShowMarkerStatus;
    start?: string;
    name?: string;
    location?: string;
  }
): LocatedShow {
  return {
    show: {
      id,
      name: opts.name ?? id,
      startDate: opts.start ?? '2026-08-01',
      location: opts.location,
    } as EnhancedShow,
    lat: opts.lat ?? 36.15,
    lng: opts.lng ?? -95.99,
    status: opts.status ?? 'open',
  };
}

describe('groupShowsByVenue', () => {
  it('groups shows with identical coordinates and keeps different ones apart', () => {
    const groups = groupShowsByVenue([
      located('a', {}),
      located('b', {}),
      located('c', { lat: 36.1500001 }),
    ]);

    expect(groups.map(g => g.shows.map(s => s.show.id))).toEqual([['a', 'b'], ['c']]);
  });

  it('sorts a group by start date, then name', () => {
    const [group] = groupShowsByVenue([
      located('late', { start: '2026-10-01' }),
      located('b-name', { start: '2026-03-01', name: 'B' }),
      located('a-name', { start: '2026-03-01', name: 'A' }),
    ]);

    expect(group.shows.map(s => s.show.id)).toEqual(['a-name', 'b-name', 'late']);
  });

  it('colors a group by its best status so an open show is never hidden', () => {
    const [group] = groupShowsByVenue([
      located('x', { status: 'closed' }),
      located('y', { status: 'open' }),
      located('z', { status: 'closing-soon' }),
    ]);

    expect(group.status).toBe('open');
  });
});

describe('bestMarkerStatus', () => {
  it('ranks open over closing-soon over closed', () => {
    expect(bestMarkerStatus(['closed', 'closing-soon'])).toBe('closing-soon');
    expect(bestMarkerStatus(['closed'])).toBe('closed');
  });
});

describe('pinAccessibleName', () => {
  it('names a single pin by show and lower-cased status', () => {
    const [group] = groupShowsByVenue([
      located('a', { name: 'Heartland UKC Nosework Trial', status: 'closing-soon' }),
    ]);
    expect(pinAccessibleName(group)).toBe('Heartland UKC Nosework Trial, closing soon');
  });

  it('names a group by count and venue, with a fallback', () => {
    const [withPlace] = groupShowsByVenue([
      located('a', { location: 'Tulsa, OK' }),
      located('b', { location: 'Tulsa, OK' }),
    ]);
    const [noPlace] = groupShowsByVenue([located('a', {}), located('b', {}), located('c', {})]);

    expect(pinAccessibleName(withPlace)).toBe('2 shows at Tulsa, OK');
    expect(pinAccessibleName(noPlace)).toBe('3 shows at this venue');
  });
});
