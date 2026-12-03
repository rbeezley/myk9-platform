import type { EnhancedShow } from '@/hooks/useBrowseShowsData';
import { deriveShowMarkerStatus, type ShowMarkerStatus } from '@/features/maps/markerStatus';

export interface LocatedShow {
  show: EnhancedShow;
  lat: number;
  lng: number;
  status: ShowMarkerStatus;
}

/** One pin: every located show that shares the same exact venue coordinates. */
export interface PinGroup {
  key: string;
  lat: number;
  lng: number;
  /** Sorted by start date, then name. */
  shows: LocatedShow[];
  /** Best status in the group, so an open show is never hidden behind a grey pin. */
  status: ShowMarkerStatus;
}

/** Split filtered shows into mappable pins and an omitted count. */
export function partitionMappableShows(shows: EnhancedShow[]): {
  located: LocatedShow[];
  omittedCount: number;
} {
  const located: LocatedShow[] = [];
  let omittedCount = 0;
  for (const show of shows) {
    if (show.latitude != null && show.longitude != null) {
      located.push({
        show,
        lat: show.latitude,
        lng: show.longitude,
        status: deriveShowMarkerStatus(show),
      });
    } else {
      omittedCount += 1;
    }
  }
  return { located, omittedCount };
}

/** Marker/legend colors — fixed palette chosen to read on OSM tiles in both themes. */
export const STATUS_META: Record<ShowMarkerStatus, { label: string; color: string }> = {
  open: { label: 'Entries open', color: '#16a34a' },
  'closing-soon': { label: 'Closing soon', color: '#d97706' },
  closed: { label: 'Not accepting entries', color: '#6b7280' },
};

/** Lower rank wins: open > closing-soon > closed. */
const STATUS_RANK: Record<ShowMarkerStatus, number> = { open: 0, 'closing-soon': 1, closed: 2 };

export function bestMarkerStatus(statuses: ShowMarkerStatus[]): ShowMarkerStatus {
  return statuses.reduce((best, s) => (STATUS_RANK[s] < STATUS_RANK[best] ? s : best), 'closed');
}

/** Group located shows by exact `lat,lng`; one group per map pin. */
export function groupShowsByVenue(located: LocatedShow[]): PinGroup[] {
  const byCoords = new Map<string, LocatedShow[]>();
  for (const item of located) {
    const key = `${item.lat},${item.lng}`;
    const bucket = byCoords.get(key);
    if (bucket) bucket.push(item);
    else byCoords.set(key, [item]);
  }
  return Array.from(byCoords, ([key, items]) => {
    const shows = [...items].sort(
      (a, b) =>
        (a.show.startDate ?? '').localeCompare(b.show.startDate ?? '') ||
        a.show.name.localeCompare(b.show.name)
    );
    return {
      key,
      lat: shows[0].lat,
      lng: shows[0].lng,
      shows,
      status: bestMarkerStatus(shows.map(s => s.status)),
    };
  });
}

/** Lower-cased status wording used in a pin's accessible name. */
const STATUS_NAME: Record<ShowMarkerStatus, string> = {
  open: 'entries open',
  'closing-soon': 'closing soon',
  closed: 'not accepting entries',
};

/** Accessible name for a pin: "<show>, closing soon" or "<N> shows at <place>". */
export function pinAccessibleName(group: PinGroup): string {
  if (group.shows.length === 1) {
    const { show, status } = group.shows[0];
    return `${show.name}, ${STATUS_NAME[status]}`;
  }
  const place = group.shows.find(s => s.show.location)?.show.location;
  return `${group.shows.length} shows at ${place ?? 'this venue'}`;
}
