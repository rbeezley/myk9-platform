import { beforeEach, describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ShowsMapView } from '../ShowsMapView';
import { partitionMappableShows } from '../ShowsMapView.helpers';
import type { EnhancedShow } from '@/hooks/useBrowseShowsData';
import { US_CENTER, MISSING_TILE_URL } from '@/features/maps/tiles';

const mapMocks = vi.hoisted(() => ({
  fitBounds: vi.fn(),
  setView: vi.fn(),
}));

// jsdom can't lay out a real Leaflet map; render structural stand-ins so the
// view's own logic (partitioning, popups, legend, empty state) is testable.
vi.mock('react-leaflet', () => ({
  MapContainer: ({
    children,
    style,
  }: {
    children?: React.ReactNode;
    style?: React.CSSProperties;
  }) => (
    <div data-testid="map-container" style={style}>
      {children}
    </div>
  ),
  TileLayer: (props: Record<string, unknown>) => (
    <div data-testid="tile-layer" data-error-tile-url={String(props.errorTileUrl ?? '')} />
  ),
  Marker: ({
    children,
    title,
    alt,
  }: {
    children?: React.ReactNode;
    title?: string;
    alt?: string;
  }) => (
    <div data-testid="map-marker" title={title} data-alt={alt}>
      {children}
    </div>
  ),
  Popup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  useMap: () => ({ ...mapMocks, getZoom: () => 4 }),
}));

function makeShow(overrides: Partial<EnhancedShow>): EnhancedShow {
  return {
    id: 'show-1',
    name: 'Summer Sniff Classic',
    organization: 'AKC',
    startDate: '2026-08-14',
    endDate: '2026-08-16',
    location: 'Expo Hall, Tulsa, OK',
    latitude: 36.15,
    longitude: -95.99,
    status: 'accepting_entries',
    events: [],
    source: 'myK9Show',
    entryOpenDate: '2026-06-01',
    entryCloseDate: '2026-08-30',
    preEntryFee: '25',
    onlineEntriesEnabled: true,
    relationship: [],
    userCanManage: false,
    userIsJudging: false,
    userHasEntries: false,
    ...overrides,
  } as EnhancedShow;
}

describe('partitionMappableShows', () => {
  it('splits located shows from ones without coordinates', () => {
    const shows = [
      makeShow({ id: 'a' }),
      makeShow({ id: 'b', latitude: null, longitude: null }),
      makeShow({ id: 'c', latitude: undefined, longitude: undefined }),
    ];

    const { located, omittedCount } = partitionMappableShows(shows);

    expect(located.map(p => p.show.id)).toEqual(['a']);
    expect(omittedCount).toBe(2);
  });

  it('derives a marker status per located show', () => {
    const { located } = partitionMappableShows([
      makeShow({ id: 'closed-show', status: 'completed' }),
    ]);
    expect(located[0].status).toBe('closed');
  });
});

describe('ShowsMapView', () => {
  beforeEach(() => {
    mapMocks.fitBounds.mockClear();
    mapMocks.setView.mockClear();
  });

  it('keeps a single show at the continental-US zoom level', () => {
    render(<ShowsMapView shows={[makeShow({})]} onSwitchToCards={vi.fn()} />);

    expect(mapMocks.setView).toHaveBeenCalledWith(US_CENTER, 4);
    expect(mapMocks.fitBounds).not.toHaveBeenCalled();
  });

  it('renders one marker per located show and the omitted-count note', () => {
    const shows = [
      makeShow({ id: 'a' }),
      makeShow({ id: 'b', latitude: 40.7, longitude: -74.0 }),
      makeShow({ id: 'no-pin', latitude: null, longitude: null }),
    ];

    render(<ShowsMapView shows={shows} onSwitchToCards={vi.fn()} />);

    expect(screen.getAllByTestId('map-marker')).toHaveLength(2);
    expect(screen.getByTestId('map-omitted-note')).toHaveTextContent(
      '1 show without a map pin not shown'
    );
  });

  it('popup links to the show details page', () => {
    render(<ShowsMapView shows={[makeShow({ id: 'show-42' })]} onSwitchToCards={vi.fn()} />);

    expect(screen.getByRole('link', { name: /view show/i })).toHaveAttribute(
      'href',
      '/shows/show-42'
    );
  });

  // MYK9-519: the map is one of three browse surfaces that thread the carried
  // dog id onward; this pins that the popup link does it too.
  it('carries an entry dog context from the browse URL into the popup link', () => {
    render(<ShowsMapView shows={[makeShow({ id: 'show-42' })]} onSwitchToCards={vi.fn()} />, {
      initialRoute: '/shows?dogId=dog-1',
    });

    expect(screen.getByRole('link', { name: /view show/i })).toHaveAttribute(
      'href',
      '/shows/show-42?dogId=dog-1'
    );
  });

  it('names a single-show pin by show and status (MYK9-2730)', () => {
    render(
      <ShowsMapView
        shows={[
          makeShow({
            name: 'Heartland UKC Nosework Trial',
            startDate: '2099-06-01',
            endDate: '2099-06-02',
            entryCloseDate: '2099-05-01',
          }),
        ]}
        onSwitchToCards={vi.fn()}
      />
    );

    const marker = screen.getByTestId('map-marker');
    expect(marker).toHaveAttribute('title', 'Heartland UKC Nosework Trial, entries open');
    expect(marker).toHaveAttribute('data-alt', 'Heartland UKC Nosework Trial, entries open');
  });

  it('draws one pin for shows at the same venue, names it, and lists every show (MYK9-2728)', () => {
    const shows = [
      makeShow({
        id: 'late',
        name: 'Fall Classic',
        startDate: '2026-10-01',
        endDate: '2026-10-02',
      }),
      makeShow({
        id: 'early',
        name: 'Spring Classic',
        startDate: '2026-03-01',
        status: 'completed',
      }),
      makeShow({ id: 'elsewhere', name: 'Far Away', latitude: 40.7, longitude: -74.0 }),
    ];

    render(<ShowsMapView shows={shows} onSwitchToCards={vi.fn()} />);

    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(2);
    const group = markers.find(m => m.getAttribute('title')?.startsWith('2 shows'));
    expect(group).toHaveAttribute('title', '2 shows at Expo Hall, Tulsa, OK');

    const links = within(group as HTMLElement).getAllByRole('link', { name: /view show/i });
    expect(links.map(l => l.getAttribute('href'))).toEqual(['/shows/early', '/shows/late']);
  });

  it('hands the tile layer a placeholder for tiles that fail to load', () => {
    // Blocked tiles never throw (leaflet 1.9.4 `_tileOnError` handles the image
    // error event), so the error boundary around this view cannot see them.
    // Passing errorTileUrl is the only thing that puts anything on screen.
    render(<ShowsMapView shows={[makeShow({ id: 'a' })]} onSwitchToCards={vi.fn()} />);

    expect(screen.getByTestId('tile-layer')).toHaveAttribute(
      'data-error-tile-url',
      MISSING_TILE_URL
    );
  });

  it('paints the surface behind a failed tile itself, rather than leaving it to leaflet', () => {
    // MISSING_TILE_URL is a translucent hatch, so the container's own background
    // is half of what a blocked-tile map looks like. It has to be inline: leaflet's
    // stylesheet carries `.leaflet-container { background: #ddd }` at the same
    // specificity and wins on source order, so a utility class here is inert —
    // which in the dark theme is a light grey rectangle.
    render(<ShowsMapView shows={[makeShow({})]} onSwitchToCards={vi.fn()} />);

    expect(screen.getByTestId('map-container')).toHaveStyle({ background: 'var(--muted)' });
  });

  it('shows the legend when pins exist', () => {
    render(<ShowsMapView shows={[makeShow({})]} onSwitchToCards={vi.fn()} />);

    expect(screen.getByText('Entries open')).toBeInTheDocument();
    expect(screen.getByText('Closing soon')).toBeInTheDocument();
    expect(screen.queryByText('Full')).not.toBeInTheDocument();
    expect(screen.queryByText('Waitlist')).not.toBeInTheDocument();
  });

  it('renders the empty state with a switch-to-cards action when nothing is mappable', () => {
    const onSwitchToCards = vi.fn();
    render(
      <ShowsMapView
        shows={[makeShow({ latitude: null, longitude: null })]}
        onSwitchToCards={onSwitchToCards}
      />
    );

    expect(screen.getByText('No shows on the map yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /view as cards/i }));
    expect(onSwitchToCards).toHaveBeenCalledTimes(1);
  });
});
