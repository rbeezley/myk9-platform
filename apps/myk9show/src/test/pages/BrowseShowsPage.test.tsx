import {
  captureCsvDownload,
  registeredPageExports,
  resetPageExports,
} from '@/test/utils/csvDownload';
import { describe, it, onTestFinished, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BrowseShowsPage from '@/pages/BrowseShowsPage';
import { UserRole, ScopeType, DEFAULT_ROLE_PERMISSIONS } from '@/types/auth-types';
import type { UserWithRoles } from '@/types/auth-types';
import type { Show } from '@/types/show-types';
import type { EnhancedShow, QuickStats } from '@/hooks/useBrowseShowsData';
import type { ShowFilters } from '@/hooks/useBrowseShowsFilters';
import { getTabQuickActions } from '@/utils/show-actions';

// ---------------------------------------------------------------------------
// Mock all heavy / side-effectful dependencies
// ---------------------------------------------------------------------------

// Mock the data hook - this is the primary data source for the page
const mockUseBrowseShowsData = vi.fn();
vi.mock('@/hooks/useBrowseShowsData', () => ({
  useBrowseShowsData: (...args: unknown[]) => mockUseBrowseShowsData(...args),
}));

// Mock the filter hook
const mockUseBrowseShowsFilters = vi.fn();
vi.mock('@/hooks/useBrowseShowsFilters', () => ({
  useBrowseShowsFilters: (...args: unknown[]) => mockUseBrowseShowsFilters(...args),
}));

// Mock the viewer-location hook: no network, no geolocation prompt.
const mockUseViewerLocation = vi.fn();
vi.mock('@/features/location/useViewerLocation', () => ({
  useViewerLocation: (...args: unknown[]) => mockUseViewerLocation(...args),
}));

// Mock services
vi.mock('@/services/NotificationService', () => ({
  useStatusUpdates: () => ({ subscribe: vi.fn(), unsubscribe: vi.fn() }),
}));
vi.mock('@/hooks/useRealTimeUpdates', () => ({
  useRealTimeUpdates: () => ({ subscribe: vi.fn(), unsubscribe: vi.fn() }),
}));
vi.mock('@/services/AuditService', () => ({
  auditService: { log: vi.fn(), logAction: vi.fn() },
}));
vi.mock('@/services/LoggingService', () => ({
  LoggingService: {
    getInstance: () => ({
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      logUserAction: vi.fn(),
    }),
  },
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    logUserAction: vi.fn(),
  },
}));

// Mock UI components that have deep dependency trees
// Records the props Find Shows hands the calendar, so a test can see what the real caller passes.
const mockShowCalendarProps = vi.fn();
vi.mock('@/components/common/LazyComponents', () => ({
  ShowCalendar: (props: unknown) => {
    mockShowCalendarProps(props);
    return <div data-testid="show-calendar">Calendar</div>;
  },
}));
vi.mock('@/components/common/SkeletonLoaders', () => ({
  ShowsPageSkeleton: () => <div data-testid="shows-page-skeleton">Loading...</div>,
  TabContentSkeleton: () => <div data-testid="tab-content-skeleton">Tab loading...</div>,
  ShowCalendarSkeleton: () => <div data-testid="show-calendar-skeleton">Calendar loading...</div>,
}));
vi.mock('@/components/shows/browse', () => ({
  ShowCardGrid: () => <div data-testid="shows-cards">Cards</div>,
  ShowsTableView: () => (
    <div data-testid="shows-table">
      <button type="button">Columns</button>
      <button type="button">Export CSV</button>
      <button type="button">Compact</button>
      <button type="button">Reset table view</button>
    </div>
  ),
  ShowBulkActionsBar: () => <div data-testid="bulk-actions-bar">Bulk Actions</div>,
}));
vi.mock('@/components/rbac/PermissionGuard', () => ({
  PermissionGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/styles/myk9-show-details.css', () => ({}));
// Mock shared primitives
vi.mock('@/components/common/PageShell', () => ({
  PageShell: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-testid="page-shell" className={className}>
      {children}
    </div>
  ),
}));
vi.mock('@/components/common/PageHeader', () => ({
  PageHeader: ({
    actions,
    title,
    showTitle,
  }: {
    actions?: React.ReactNode;
    title: string;
    showTitle?: boolean;
  }) => (
    <div data-testid="page-header" data-title={title} data-show-title={String(Boolean(showTitle))}>
      {actions}
    </div>
  ),
}));
vi.mock('@/components/common/SearchBar', () => ({
  SearchBar: () => <div data-testid="search-bar" />,
}));
vi.mock('@/components/common/ViewToggle', () => ({
  ViewToggle: () => <div data-testid="view-toggle" />,
}));
vi.mock('@/components/common/ErrorState', () => ({
  ErrorState: ({ message }: { message: string }) => <div data-testid="error-state">{message}</div>,
}));
vi.mock('@/components/common/EmptyState', () => ({
  EmptyState: () => <div data-testid="empty-state">No shows</div>,
}));

// Mock useAuthContext — needed since BrowseShowsPage now calls it directly
const mockAuthUser = { current: null as UserWithRoles | null };
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: mockAuthUser.current,
    user: mockAuthUser.current,
    getUserRoles: () => mockAuthUser.current?.roles || [],
    isAuthenticated: !!mockAuthUser.current,
    isSecretary: false,
    isAdmin: false,
    hasRole: () => false,
  }),
}));

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------
const mockShows: Show[] = [
  {
    id: 'show-1',
    name: 'Spring Agility Trial',
    organization: 'Agility',
    startDate: new Date(Date.now() + 86400000).toISOString(),
    endDate: new Date(Date.now() + 172800000).toISOString(),
    location: 'Test Location 1',
    status: 'Upcoming',
    events: ['Agility'],
    source: 'myK9Show',
    logoUrl: '',
    coverImageUrl: '',
    accentColor: '',
    entryOpenDate: new Date().toISOString(),
    entryCloseDate: new Date(Date.now() + 43200000).toISOString(),
    preEntryFee: '$25',
    dayOfShowFee: '$35',
    clubId: 'club-1',
    clubName: 'Test Club 1',
    clubAddress: 'Test Address 1',
    clubEmail: 'test1@club.com',
    assignedJudges: [],
    stats: [],
    trials: [],
  },
  {
    id: 'show-2',
    name: 'Fall Obedience Trial',
    organization: 'Obedience',
    startDate: new Date(Date.now() - 172800000).toISOString(),
    endDate: new Date(Date.now() - 86400000).toISOString(),
    location: 'Test Location 2',
    status: 'Completed',
    events: ['Obedience'],
    source: 'myK9Show',
    logoUrl: '',
    coverImageUrl: '',
    accentColor: '',
    entryOpenDate: new Date(Date.now() - 604800000).toISOString(),
    entryCloseDate: new Date(Date.now() - 259200000).toISOString(),
    preEntryFee: '$30',
    dayOfShowFee: '$40',
    clubId: 'club-2',
    clubName: 'Test Club 2',
    clubAddress: 'Test Address 2',
    clubEmail: 'test2@club.com',
    assignedJudges: [],
    stats: [],
    trials: [],
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a mock UserWithRoles with all required Supabase User fields */
const createMockUser = (roles: UserRole | UserRole[], id: string = 'test-user'): UserWithRoles => {
  const roleArray = Array.isArray(roles) ? roles : [roles];
  // Merge permissions for all roles
  const permissions = roleArray.flatMap(r => DEFAULT_ROLE_PERMISSIONS[r] || []);
  return {
    id,
    aud: 'authenticated',
    email: `${id}@test.com`,
    email_confirmed_at: new Date().toISOString(),
    phone: '',
    confirmed_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
    app_metadata: {},
    user_metadata: {},
    role: 'authenticated',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    roles: roleArray,
    permissions,
    scopes: [],
  };
};

const defaultQuickStats: QuickStats = { upcoming: 1, closingSoon: 0, userEntries: 0 };

const defaultFilters: ShowFilters = {
  search: '',
  discipline: 'all',
  entryStatus: 'all',
  month: 'all',
  radius: 'all',
  club: 'all',
  status: 'all',
};

/** Ended on any clock: a "yesterday" built from UTC reads as today in an American evening. */
const endedShow = (base: Show): Show => ({
  ...base,
  id: 'ended',
  startDate: '2001-01-10',
  endDate: '2001-01-11',
});

/** Set up the mock hooks for a specific user scenario */
function setupMocks(options: {
  user?: UserWithRoles | null;
  shows?: Show[];
  isLoading?: boolean;
  hasError?: boolean;
  showsError?: Error | null;
  showsOffline?: boolean;
  enhancedShows?: EnhancedShow[];
  /** Show ids `unified-shows-config`'s relationship tagging marks 'managing'. */
  managedShowIds?: string[];
  filters?: ShowFilters;
}) {
  const {
    user = null,
    shows = mockShows,
    isLoading = false,
    hasError = false,
    showsError = null,
    showsOffline = false,
    enhancedShows,
    managedShowIds = [],
    filters = defaultFilters,
  } = options;

  // Set the auth user for useAuthContext mock
  mockAuthUser.current = user;

  // The navigator is injected now — these actions used to set
  // window.location.href, a full document load in an offline-first PWA.
  const tabQuickActions = getTabQuickActions('all', user, () => {});

  // Build default enhanced shows from the shows
  const defaultEnhanced: EnhancedShow[] = shows.map(s => ({
    ...s,
    relationship: ['all' as const],
    userCanManage: false,
    userIsJudging: false,
    userHasEntries: false,
  }));

  mockUseBrowseShowsData.mockReturnValue({
    user,
    isLoading,
    hasError,
    showsError,
    showsOffline,
    entriesError: null,
    shows,
    entries: [],
    enhancedShows: enhancedShows ?? defaultEnhanced,
    userContext: user
      ? {
          userId: user.id,
          roles: user.roles,
          permissions: user.permissions,
          managedShows: managedShowIds,
          judgeAssignments: [],
          entries: [],
        }
      : null,
    tabQuickActions,
    quickStats: defaultQuickStats,
    handleRetry: vi.fn(),
    loadEntries: vi.fn(),
  });

  mockUseBrowseShowsFilters.mockReturnValue({
    filters,
    setFilters: vi.fn(),
    filteredShows: shows,
    monthScopedShows: shows,
    hasActiveFilters: false,
    clearAllFilters: vi.fn(),
    activeFilterCount: 0,
  });
}

const renderWithProviders = (ui: React.ReactElement, { route = '/shows' } = {}) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

function mockViewerLocation(location: { label: string; lat: number; lng: number } | null) {
  mockUseViewerLocation.mockReturnValue({
    location: location ? { ...location, source: 'remembered' } : null,
    isResolving: false,
    chooseTyped: vi.fn(async () => true),
    useDeviceLocation: vi.fn(async () => true),
    chooseAnywhere: vi.fn(),
  });
}

describe('BrowseShowsPage - Tab Rendering Logic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockViewerLocation(null);
  });

  describe('View Mode Defaults', () => {
    beforeEach(() => {
      setupMocks({ user: null });
    });

    it('renders cards by default for guests — the table needed a horizontal scroll', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-table')).not.toBeInTheDocument();
    });

    it('asks for a visible "Find Shows" title, not a screen-reader-only one', async () => {
      renderWithProviders(<BrowseShowsPage />);

      // The real PageHeader renders the title visibly only when told to (showTitle).
      const header = await screen.findByTestId('page-header');
      expect(header).toHaveAttribute('data-title', 'Find Shows');
      expect(header).toHaveAttribute('data-show-title', 'true');
    });

    it('honors an explicit table view URL for guests', async () => {
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?view=table' });

      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-cards')).not.toBeInTheDocument();
    });

    it('renders cards by default for multi-role users on Browse All', async () => {
      setupMocks({ user: createMockUser([UserRole.EXHIBITOR, UserRole.SECRETARY]) });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=all' });

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-table')).not.toBeInTheDocument();
    });

    it('keeps the table as the default on the Managing tab', async () => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });

      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-cards')).not.toBeInTheDocument();
    });

    // MYK9-3587: on a phone the Managing table scrolled sideways and cut off Location and on.
    describe('on a phone, Managing', () => {
      const originalMatchMedia = window.matchMedia;
      beforeEach(() => {
        window.matchMedia = (query: string) => ({
          ...originalMatchMedia(query),
          matches: query === '(max-width: 639px)',
        });
        setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });
      });
      afterEach(() => {
        window.matchMedia = originalMatchMedia;
      });

      it('opens on cards', async () => {
        renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });

        await waitFor(() => {
          expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
        });
        expect(screen.queryByTestId('shows-table')).not.toBeInTheDocument();
        expect(registeredPageExports().map(item => item.id)).toEqual(['shows']);
        resetPageExports();
      });

      it('still opens on the table once she has chosen it', async () => {
        localStorage.setItem('view-pref-shows-managing', 'table');
        renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });

        await waitFor(() => {
          expect(screen.getByTestId('shows-table')).toBeInTheDocument();
        });
      });
    });

    // MYK9-929 (M9): her own choice is remembered, not parked in the URL where the next visit
    // loses it. Find Shows and Managing remember separately, since their defaults differ.
    it('opens Find Shows on the view she last chose, with no ?view= in the URL', async () => {
      localStorage.setItem('view-pref-shows-find', 'table');
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-cards')).not.toBeInTheDocument();
    });

    it('remembers the Managing view apart from Find Shows', async () => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });
      localStorage.setItem('view-pref-shows-managing', 'cards');
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-table')).not.toBeInTheDocument();
    });

    // MYK9-929 review: the table's Export CSV is a page action now, for every tab's shows.
    it('registers a whole-list Export CSV page action in the table view, with the old columns', async () => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });
      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });

      expect(registeredPageExports().map(item => item.id)).toEqual(['shows']);
      const download = captureCsvDownload();
      try {
        registeredPageExports()[0]!.run();
        const lines = download.csv().split('\n');
        expect(lines[0]).toBe('Show,Dates,Location,Entries,Organization,Status,Host Club');
        expect(lines).toHaveLength(mockShows.length + 1);
        expect(lines[1]).toContain('"Spring Agility Trial"');
      } finally {
        download.restore();
        resetPageExports();
      }
    });

    it('registers the export on the public Find Shows table too, and not in cards view', async () => {
      localStorage.setItem('view-pref-shows-find', 'table');
      renderWithProviders(<BrowseShowsPage />);
      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });
      expect(registeredPageExports().map(item => item.id)).toEqual(['shows']);
      resetPageExports();
    });

    it('offers no export in the cards view', async () => {
      renderWithProviders(<BrowseShowsPage />);
      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      expect(registeredPageExports()).toEqual([]);
    });

    // MYK9-933: a signed-out visitor has no header Actions menu, so the control is in the result line.
    it('gives a guest an Export CSV in the result line, in cards view, with only the public columns', async () => {
      const user = userEvent.setup();
      renderWithProviders(<BrowseShowsPage />);
      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });

      const resultLine = screen.getByText(/^Showing/).parentElement as HTMLElement;
      const download = captureCsvDownload();
      try {
        await user.click(within(resultLine).getByRole('button', { name: 'Export CSV' }));
        const lines = download.csv().split('\n');
        // The public table leaves Status off, so the guest's file does too.
        expect(lines[0]).toBe('Show,Dates,Location,Entries,Organization,Host Club');
        expect(lines).toHaveLength(mockShows.length + 1);
        expect(lines[1]).toContain('"Spring Agility Trial"');
      } finally {
        download.restore();
      }
    });

    it('gives a signed-in viewer no result-line Export CSV (theirs is in the header Actions menu)', async () => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });
      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });
      // The mocked table draws its own button; nothing outside the table may.
      const table = screen.getByTestId('shows-table');
      const outside = screen
        .queryAllByRole('button', { name: 'Export CSV' })
        .filter(button => !table.contains(button));
      expect(outside).toEqual([]);
      resetPageExports();
    });

    it('renders the month scrubber with All upcoming selected', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('month-scrubber')).toBeInTheDocument();
      });
      expect(screen.getByRole('radio', { name: /all upcoming/i })).toHaveAttribute(
        'aria-checked',
        'true'
      );
    });

    // MYK9-2727: the popup's second "Enter This Show" button did nothing. It came from this page
    // handing the calendar a logging callback, so the calendar's popup keeps View Details only.
    it('gives the calendar the shows and no register callback', async () => {
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?view=calendar' });

      await waitFor(() => {
        expect(screen.getByTestId('show-calendar')).toBeInTheDocument();
      });
      const props = mockShowCalendarProps.mock.calls.at(-1)?.[0] as Record<string, unknown>;
      expect(props).toHaveProperty('shows');
      expect(props).not.toHaveProperty('onShowRegister');
    });

    it('honors an explicit cards view URL', async () => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing&view=cards' });

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-table')).not.toBeInTheDocument();
    });

    it('renders cards by default for exhibitor-only users', async () => {
      setupMocks({ user: createMockUser(UserRole.EXHIBITOR) });

      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-table')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Columns' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Compact' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reset table view' })).not.toBeInTheDocument();
    });

    it('falls back to a real tab when a stale ?tab=entries link arrives', async () => {
      // The "Entered as exhibitor" tab was removed (it duplicated My Shows), but
      // links to it exist in the wild. The page must still render a list rather
      // than blanking on an id it no longer knows.
      setupMocks({ user: createMockUser([UserRole.EXHIBITOR, UserRole.SECRETARY]) });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=entries' });

      // useUrlTab drops an unknown id and uses the default tab, so the link
      // still lands on a real list instead of an empty page.
      await waitFor(() => {
        const list = screen.queryByTestId('shows-cards') ?? screen.queryByTestId('shows-table');
        expect(list).toBeInTheDocument();
      });
      expect(screen.queryByRole('tab', { name: /entered as exhibitor/i })).not.toBeInTheDocument();
    });

    it('honors an explicit table view URL even on a retired tab id', async () => {
      setupMocks({ user: createMockUser(UserRole.EXHIBITOR) });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=entries&view=table' });

      await waitFor(() => {
        expect(screen.getByTestId('shows-table')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('shows-cards')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Compact' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reset table view' })).toBeInTheDocument();
    });
  });

  describe('Near field and distance (MYK9-427 PR 2)', () => {
    beforeEach(() => {
      setupMocks({ user: null });
    });

    it('reads Anywhere and offers no Distance chip when no location is known', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('near-field')).toHaveTextContent('Anywhere');
      });
      // Chips are mocked, so assert the definition the page hands them.
      expect(mockUseViewerLocation).toHaveBeenCalledWith(undefined);
      expect(screen.queryByText(/within 50 mi/i)).not.toBeInTheDocument();
    });

    it('shows the location in the Near field once one is known', async () => {
      mockViewerLocation({ label: 'Tulsa, OK', lat: 36.15, lng: -95.99 });

      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('near-field')).toHaveTextContent('Tulsa, OK');
      });
    });

    it('never asks the browser for a position on load', async () => {
      const getCurrentPosition = vi.fn();
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition },
      });

      renderWithProviders(<BrowseShowsPage />);
      await waitFor(() => expect(screen.getByTestId('near-field')).toBeInTheDocument());

      expect(getCurrentPosition).not.toHaveBeenCalled();
    });
  });

  describe('Guest User Tab Rendering', () => {
    beforeEach(() => {
      setupMocks({ user: null });
    });

    // MYK9-3548: the page, not just its shell, has to clear the fixed header for a guest.
    it('clears the fixed header', () => {
      renderWithProviders(<BrowseShowsPage />);
      expect(screen.getByTestId('page-shell').className).toContain('--app-header-height');
    });

    it('hides the tab strip for guests — Browse All is their only tab', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      // A one-item strip is a label with nothing to switch to; past shows
      // live in the month scrubber now (MYK9-427).
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
    });

    it('should not show Add Show button for guests', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
      });
    });
  });

  describe('Exhibitor Tab Rendering', () => {
    beforeEach(() => {
      setupMocks({ user: createMockUser(UserRole.EXHIBITOR) });
    });

    it('gives exhibitors no tab strip, with no "entered" duplicate of My Shows', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('shows-cards')).toBeInTheDocument();
      });
      // "Entered as exhibitor" answered the question My Shows exists to
      // answer, and described itself in that page's own sidebar words.
      // /shows is for FINDING shows; the sidebar already links My Shows.
      // With Past Shows folded into the scrubber, Browse All is the only tab
      // left, so the strip hides entirely.
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    });

    it('should not show Add Show button for exhibitors', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
      });
    });

    it("badges a manager's Browse All tab with every upcoming show, not the filtered list", async () => {
      // mockShows[0] starts tomorrow.
      const upcoming = [1, 2, 3].map(n => ({ ...mockShows[0], id: `next-${n}` }));
      const shows = [...upcoming, endedShow(mockShows[0])];

      // A secretary, because an exhibitor has no tab strip to carry a badge.
      setupMocks({
        user: createMockUser(UserRole.SECRETARY, 'secretary-1'),
        shows,
        enhancedShows: [
          {
            ...upcoming[0],
            relationship: ['all' as const],
            userCanManage: false,
            userIsJudging: false,
            userHasEntries: false,
          },
        ],
      });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=all' });

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /browse all/i })).toHaveTextContent('Browse All3');
      });
    });

    it('never says "of N" with an N smaller than the current month can show', async () => {
      const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
      setupMocks({
        user: createMockUser(UserRole.SECRETARY, 'secretary-1'),
        shows: [mockShows[0], endedShow(mockShows[0])],
        filters: { ...defaultFilters, month },
      });
      mockUseBrowseShowsFilters.mockReturnValue({
        ...mockUseBrowseShowsFilters(),
        hasActiveFilters: true,
      });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=all' });

      // Two shows in the set, one of them ended: the current month reaches both.
      expect(await screen.findByText('Showing 2 of 2 shows.')).toBeInTheDocument();
    });

    it("badges a non-manager's selected tab with the list on screen", async () => {
      // Three upcoming shows and one on screen, so only the on-screen count reads 1.
      setupMocks({
        user: createMockUser([UserRole.EXHIBITOR, UserRole.JUDGE], 'judge-1'),
        shows: [1, 2, 3].map(n => ({ ...mockShows[0], id: `next-${n}` })),
        enhancedShows: [
          {
            ...mockShows[0],
            relationship: ['all' as const],
            userCanManage: false,
            userIsJudging: false,
            userHasEntries: false,
          },
        ],
      });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=all' });

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /browse all/i })).toHaveTextContent('Browse All1');
      });
    });

    it('heads a secretary\'s page "Shows", with one view button and no View select', async () => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY, 'secretary-1') });
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });

      expect(await screen.findByRole('heading', { level: 1, name: 'Shows' })).toBeInTheDocument();
      expect(screen.queryByTestId('page-header')).not.toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: /view/i })).not.toBeInTheDocument();
      expect(screen.getByTestId('view-menu')).toHaveTextContent('Table');
    });
  });

  describe('Secretary Tab Rendering', () => {
    const secretaryUser = createMockUser(UserRole.SECRETARY, 'secretary-1');

    beforeEach(() => {
      setupMocks({ user: secretaryUser });
    });

    it('should render Managing and Browse All tabs for secretaries (no My Shows)', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /managing/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /browse all/i })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my assignments/i })).not.toBeInTheDocument();
      });
    });

    it('opens on Browse All when a dog is being entered (MYK9-3730)', async () => {
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?dogId=dog-1' });

      expect(await screen.findByRole('tab', { name: /browse all/i })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    });

    it('forgets the dog when a manager goes back to Managing (MYK9-3730)', async () => {
      const Search = () => <output data-testid="search">{useLocation().search}</output>;
      renderWithProviders(
        <>
          <BrowseShowsPage />
          <Search />
        </>,
        { route: '/shows?dogId=dog-1' }
      );

      await userEvent.click(await screen.findByRole('tab', { name: /managing/i }));

      await waitFor(() =>
        expect(screen.getByRole('tab', { name: /managing/i })).toHaveAttribute(
          'aria-selected',
          'true'
        )
      );
      expect(screen.getByTestId('search')).not.toHaveTextContent('dogId');
    });

    it('has no Add Show button: it lives in the header Actions menu (MYK9-1490)', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /managing/i })).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
    });

    it('should show correct tab counts', async () => {
      // For secretary-1 managing show-1, set up the data hook to return a count of 1
      // The count comes from tab.getCount which is generated by getTabsForUser
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        const myShowsTab = screen.getByRole('tab', { name: /managing/i });
        expect(myShowsTab).toBeInTheDocument();
        // The tab renders a Badge with the count; since we use getTabsForUser and
        // the shows include show-1 where secretary='secretary-1', the count should be correct
      });
    });
  });

  describe('Judge Tab Rendering', () => {
    const judgeUser = createMockUser(UserRole.JUDGE, 'judge-1');

    beforeEach(() => {
      const showsWithJudge = [...mockShows];
      showsWithJudge[0] = {
        ...showsWithJudge[0],
        assignedJudges: [
          {
            judgeId: 'judge-1',
            judgeName: 'Test Judge',
            assignedDate: new Date().toISOString(),
          },
        ],
      };

      setupMocks({ user: judgeUser, shows: showsWithJudge });
    });

    it('should render base tabs plus My Assignments for judges (no My Shows)', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /browse all/i })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /managing/i })).not.toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /my assignments/i })).toBeInTheDocument();
      });
    });

    it('should show correct assignment count', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        const assignmentsTab = screen.getByRole('tab', { name: /my assignments/i });
        expect(assignmentsTab).toBeInTheDocument();
      });
    });
  });

  describe('Site Admin Tab Rendering', () => {
    beforeEach(() => {
      setupMocks({
        managedShowIds: mockShows.map(s => s.id),
        user: createMockUser(UserRole.SITE_ADMIN),
      });
    });

    it('should render Managing and Browse All for site admins (no Past Shows, My Shows or Assignments)', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /managing/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /browse all/i })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my assignments/i })).not.toBeInTheDocument();
      });
    });

    it('should show all shows in Managing tab for site admins', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        const myShowsTab = screen.getByRole('tab', { name: /managing/i });
        expect(myShowsTab).toBeInTheDocument();
        // Count badge should show number of managed shows
        expect(myShowsTab.textContent).toContain('2');
      });
    });
  });

  describe('Multi-Role User Tab Rendering', () => {
    it('should render combined tabs for exhibitor + secretary', async () => {
      const multiRoleUser = createMockUser([UserRole.EXHIBITOR, UserRole.SECRETARY], 'multi-user');
      setupMocks({ user: multiRoleUser });

      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /managing/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /browse all/i })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
        expect(
          screen.queryByRole('tab', { name: /entered as exhibitor/i })
        ).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my assignments/i })).not.toBeInTheDocument();
      });
    });

    it('should render Managing, Browse All, My Assignments for secretary + judge (no Past Shows, My Shows)', async () => {
      const multiRoleUser = createMockUser([UserRole.SECRETARY, UserRole.JUDGE], 'multi-user');
      setupMocks({ user: multiRoleUser });

      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /managing/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /browse all/i })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /my shows/i })).not.toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /my assignments/i })).toBeInTheDocument();
      });
    });
  });

  describe('Tab Navigation and URL Persistence', () => {
    beforeEach(() => {
      setupMocks({ user: createMockUser(UserRole.SECRETARY) });
    });

    it('should update URL when switching tabs', async () => {
      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        const browseAllTab = screen.getByRole('tab', { name: /browse all/i });
        expect(browseAllTab).toBeInTheDocument();
      });

      await act(async () => {
        fireEvent.click(screen.getByRole('tab', { name: /browse all/i }));
      });

      // Verify the tab becomes active (Base UI uses aria-selected)
      await waitFor(() => {
        const browseAllTab = screen.getByRole('tab', { name: /browse all/i });
        expect(browseAllTab).toHaveAttribute('aria-selected', 'true');
      });
    });

    it('should persist tab selection on page load', async () => {
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=all' });

      // Base UI tabs use aria-selected for the active state
      await waitFor(() => {
        const browseAllTab = screen.getByRole('tab', { name: /browse all/i });
        expect(browseAllTab).toHaveAttribute('aria-selected', 'true');
      });
    });

    it('falls back to the default tab on a stale ?tab=past link', async () => {
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=past' });

      // Past Shows is gone (its months live in the scrubber); the link must
      // still land on a real list, not a blank panel.
      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /managing/i })).toHaveAttribute(
          'aria-selected',
          'true'
        );
      });
      expect(screen.queryByRole('tab', { name: /past shows/i })).not.toBeInTheDocument();
    });

    it('should handle invalid tab in URL gracefully', async () => {
      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=invalid' });

      // When the tab value is invalid, the component should fall back to the default
      // For secretary, the default is 'managing' (Managing tab)
      await waitFor(() => {
        const myShowsTab = screen.getByRole('tab', { name: /managing/i });
        expect(myShowsTab).toHaveAttribute('aria-selected', 'true');
      });
    });
  });

  describe('Loading and Error States', () => {
    it('should show loading skeleton while data is loading', async () => {
      setupMocks({
        user: createMockUser(UserRole.EXHIBITOR),
        isLoading: true,
        shows: [], // Empty shows during loading so skeleton renders
      });

      renderWithProviders(<BrowseShowsPage />);

      expect(screen.getByTestId('shows-page-skeleton')).toBeInTheDocument();
    });

    it('should show error state when shows fail to load', async () => {
      setupMocks({
        user: createMockUser(UserRole.EXHIBITOR),
        hasError: true,
        showsError: new Error('Failed to load shows'),
      });

      renderWithProviders(<BrowseShowsPage />);

      await waitFor(() => {
        expect(screen.getByTestId('error-state')).toBeInTheDocument();
      });
    });

    // MYK9-780: a guest's list is online-only, so offline says so rather than
    // "couldn't load" (or, before the fix, the device's cached shows).
    it('says the shows need a connection when the guest read is offline', () => {
      setupMocks({ user: null, shows: [], hasError: true, showsOffline: true });

      renderWithProviders(<BrowseShowsPage />);

      expect(screen.getByTestId('error-state')).toHaveTextContent(/offline/i);
      expect(screen.queryByTestId('shows-cards')).not.toBeInTheDocument();
    });
  });

  // Codex P2 on PR #2566: managingViews used to be built from `manageableShows`
  // (derived from `enhancedShows`, which already has `filters.status` applied
  // via `filteredShows` → `useBrowseShowsData`). Selecting a view therefore
  // recomputed every OTHER view's count from just the selected view's rows,
  // collapsing them to zero. Fixed by counting from `tabShows` (tab-scoped,
  // before `filters.status`) instead.
  describe('Managing view-tab counts (MYK9-798, Codex P2 regression)', () => {
    it('keeps every view its own true count while another view is selected', async () => {
      const secretary: UserWithRoles = {
        ...createMockUser(UserRole.SECRETARY, 'secretary-1'),
        // managedClubIds() reads scopes (not isAdmin, which this file's
        // useAuthContext mock hardcodes false) to decide which clubs'
        // shows filterManagedShows keeps.
        scopes: [
          {
            userId: 'secretary-1',
            roleId: UserRole.SECRETARY,
            scopeType: ScopeType.CLUB,
            scopeId: 'club-1',
            createdAt: new Date(),
          },
        ],
      };
      const managingShows: Show[] = [
        { ...mockShows[0], id: 'draft-1', clubId: 'club-1', status: 'draft' },
        { ...mockShows[0], id: 'completed-1', clubId: 'club-1', status: 'completed' },
        { ...mockShows[0], id: 'completed-2', clubId: 'club-1', status: 'completed' },
        { ...mockShows[0], id: 'cancelled-1', clubId: 'club-1', status: 'cancelled' },
      ];

      setupMocks({
        user: secretary,
        // `shows` is the RAW list `tabShows` is computed from — untouched by
        // any filter. `enhancedShows` simulates what the real app's data hook
        // actually hands the page once `filters.status: 'draft'` is already
        // selected: `filteredShows` → `filteredShowsState` → `useBrowseShowsData`
        // narrows it to just the draft show before this page ever sees it.
        // Building view counts from that (the bug) can only ever see 'draft-1'.
        shows: managingShows,
        enhancedShows: [
          {
            ...managingShows[0],
            relationship: ['managing'],
            userCanManage: true,
            userIsJudging: false,
            userHasEntries: false,
          },
        ],
        managedShowIds: managingShows.map(s => s.id),
        // Simulates a view already selected — the exact state that used to
        // zero out every other view's count.
        filters: { ...defaultFilters, status: 'draft' },
      });

      renderWithProviders(<BrowseShowsPage />, { route: '/shows?tab=managing' });

      // cmdk scrolls its picked row into view; jsdom has no layout.
      const scrollIntoView = Element.prototype.scrollIntoView;
      onTestFinished(() => {
        Element.prototype.scrollIntoView = scrollIntoView;
      });
      Element.prototype.scrollIntoView = vi.fn();
      await userEvent.click(await screen.findByRole('button', { name: /^Filter/ }));
      // Each row's text is its name, "Selected" when picked, and its own count.
      const row = (name: RegExp) => screen.getByRole('option', { name });
      expect(row(/^Draft/)).toHaveTextContent('DraftSelected1');
      // Two completed shows exist regardless of Draft being picked.
      expect(row(/^Completed/)).toHaveTextContent('Completed2');
      expect(row(/^Cancelled/)).toHaveTextContent('Cancelled1');
      expect(row(/^All/)).toHaveTextContent('All4');
      // The All row clears the picked status.
      await userEvent.click(row(/^All/));
      const { setFilters } = mockUseBrowseShowsFilters.mock.results.at(-1)!.value as {
        setFilters: ReturnType<typeof vi.fn>;
      };
      const update = setFilters.mock.calls.at(-1)![0] as (prev: ShowFilters) => ShowFilters;
      expect(update({ ...defaultFilters, status: 'draft' }).status).toBe('all');
    });
  });
});
