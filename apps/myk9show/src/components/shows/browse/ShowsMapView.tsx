import { useEffect, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
// Must follow leaflet.css: contains Leaflet's z-indexes so app overlays win.
import '@/features/maps/leaflet-stacking.css';
import { MapPinOff } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import type { EnhancedShow } from '@/hooks/useBrowseShowsData';
import type { ShowMarkerStatus } from '@/features/maps/markerStatus';
import { OSM_TILE_URL, OSM_ATTRIBUTION, US_CENTER, MISSING_TILE_URL } from '@/features/maps/tiles';
import {
  groupShowsByVenue,
  partitionMappableShows,
  pinAccessibleName,
  STATUS_META,
  type LocatedShow,
} from './ShowsMapView.helpers';
import { GroupPopupBody, ShowPopupBody, StatusDot } from './ShowsMapView.popup';

/**
 * Teardrop pin as a divIcon so each status gets its own color without icon assets.
 * A count above 1 swaps the white dot for a larger disc carrying the number.
 */
function buildStatusIcon(status: ShowMarkerStatus, count = 1): L.DivIcon {
  const { color } = STATUS_META[status];
  const center =
    count > 1
      ? `<text x="22" y="21" text-anchor="middle" font-size="11" font-weight="700" font-family="system-ui, sans-serif" fill="${color}">${count > 99 ? '99+' : count}</text>`
      : '';
  return L.divIcon({
    className: '',
    html: `<svg width="44" height="44" viewBox="0 0 44 44" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.4))">
      <path d="M22 3C14.3 3 8 9.3 8 17c0 10.5 14 24 14 24s14-13.5 14-24C36 9.3 29.7 3 22 3z" fill="${color}"/>
      <circle cx="22" cy="17" r="${count > 1 ? 9 : 5}" fill="white"/>
      ${center}
    </svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 44],
    popupAnchor: [0, -40],
  });
}

// Built once — a fresh DivIcon per marker per render would re-run setIcon on every pin.
const STATUS_ICONS = Object.fromEntries(
  (Object.keys(STATUS_META) as ShowMarkerStatus[]).map(st => [st, buildStatusIcon(st)])
) as Record<ShowMarkerStatus, L.DivIcon>;

const GROUP_ICONS = new Map<string, L.DivIcon>();
function groupIcon(status: ShowMarkerStatus, count: number): L.DivIcon {
  const key = `${status}:${count}`;
  let icon = GROUP_ICONS.get(key);
  if (!icon) {
    icon = buildStatusIcon(status, count);
    GROUP_ICONS.set(key, icon);
  }
  return icon;
}

/** Leaflet puts `title` on a divIcon; mirror it as aria-label so the name is explicit. */
function nameIcon(name: string) {
  return {
    add: (e: L.LeafletEvent) => {
      (e.target as L.Marker).getElement()?.setAttribute('aria-label', name);
    },
  };
}

const US_ZOOM = 4;

/** Fits the viewport to the current pins whenever the filtered set changes. */
function FitToPins({ located }: { located: LocatedShow[] }) {
  const map = useMap();
  // Background refetches rebuild `located` with identical content; keying the
  // effect on a content signature stops refits from yanking the user's pan/zoom.
  const pinsKey = located.map(p => `${p.show.id}:${p.lat}:${p.lng}`).join('|');
  const locatedRef = useRef(located);
  useEffect(() => {
    locatedRef.current = located;
  }, [located]);
  useEffect(() => {
    const pins = locatedRef.current;
    if (pins.length === 0) return;
    if (pins.length === 1) {
      map.setView(US_CENTER, US_ZOOM);
      return;
    }
    const bounds = L.latLngBounds(pins.map(p => [p.lat, p.lng] as [number, number]));
    map.fitBounds(bounds.pad(0.2), { maxZoom: 10 });
  }, [map, pinsKey]);
  return null;
}

function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {(Object.keys(STATUS_META) as ShowMarkerStatus[]).map(status => (
        <span
          key={status}
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <StatusDot status={status} className="inline-block h-2.5 w-2.5 rounded-full" />
          {STATUS_META[status].label}
        </span>
      ))}
    </div>
  );
}

interface ShowsMapViewProps {
  shows: EnhancedShow[];
  onSwitchToCards: () => void;
}

/**
 * Map view mode for Find Shows: the current filtered show list rendered as
 * status-colored pins. Pure renderer — all filtering lives upstream in
 * useBrowseShowsFilters, identical to the cards/table/calendar views.
 */
export function ShowsMapView({ shows, onSwitchToCards }: ShowsMapViewProps) {
  const { located, omittedCount } = useMemo(() => partitionMappableShows(shows), [shows]);
  const groups = useMemo(() => groupShowsByVenue(located), [located]);

  if (located.length === 0) {
    return (
      <EmptyState
        icon={MapPinOff}
        title="No shows on the map yet"
        description="None of the matching shows have a confirmed venue pin. They're still listed in the other views."
        action={{ label: 'View as cards', onClick: onSwitchToCards }}
      />
    );
  }

  return (
    <div className="mt-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MapLegend />
        {omittedCount > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="map-omitted-note">
            {omittedCount} {omittedCount === 1 ? 'show' : 'shows'} without a map pin not shown
          </p>
        )}
      </div>
      <div className="overflow-hidden rounded-lg border border-border">
        {/*
          The background is inline, not a `bg-muted` class: leaflet's own stylesheet
          carries `.leaflet-container { background: #ddd }` at the same specificity
          and wins on source order, so a class here is silently inert. It matters
          because MISSING_TILE_URL is a translucent hatch — whatever sits behind it
          is what a blocked-tile map actually looks like, and leaflet's grey is a
          glaring light rectangle in the dark theme.
        */}
        <MapContainer
          center={US_CENTER}
          zoom={US_ZOOM}
          style={{
            height: 'min(70vh, 640px)',
            width: '100%',
            background: 'var(--muted)',
          }}
          scrollWheelZoom
        >
          <TileLayer
            url={OSM_TILE_URL}
            attribution={OSM_ATTRIBUTION}
            errorTileUrl={MISSING_TILE_URL}
          />
          <FitToPins located={located} />
          {groups.map(group => {
            const name = pinAccessibleName(group);
            const single = group.shows.length === 1;
            return (
              <Marker
                // The name is in the key: react-leaflet does not re-apply title/aria-label on update.
                key={`${group.key}:${group.shows.map(s => s.show.id).join(',')}:${group.status}:${name}`}
                position={[group.lat, group.lng]}
                icon={
                  single ? STATUS_ICONS[group.status] : groupIcon(group.status, group.shows.length)
                }
                title={name}
                alt={name}
                eventHandlers={nameIcon(name)}
              >
                <Popup>
                  {single ? (
                    <ShowPopupBody {...group.shows[0]} />
                  ) : (
                    <GroupPopupBody shows={group.shows} />
                  )}
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
    </div>
  );
}
