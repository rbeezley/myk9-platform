import { useIsPageManagerView } from '@/features/admin-help/pageManagerView';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ShowDetailsPage from '@/pages/ShowDetailsPage';
import type { GeneratedPremium } from '@/types/premium-types';
import { friendlySaveError } from '@/utils/friendlySaveError';

const publishExperienceMock = vi.hoisted(() => vi.fn());
const runPremiumPublishOperationMock = vi.hoisted(() => vi.fn());
const updateShowLocallyMock = vi.hoisted(() => vi.fn());
const updateShowMutationMock = vi.hoisted(() => vi.fn());
const saveShowDraftStyleMock = vi.hoisted(() => vi.fn());
const showStoreState = vi.hoisted(() => ({ shows: [] as Array<Record<string, unknown>> }));
const notificationsSuccessMock = vi.hoisted(() => vi.fn());
const notificationsErrorMock = vi.hoisted(() => vi.fn());
const getEntriesForShowMock = vi.hoisted(() => vi.fn());
const getEntriesByShowMock = vi.hoisted(() => vi.fn());
const showEditPanelMock = vi.hoisted<{
  impl: (props: {
    open?: boolean;
    onSave: (data: Record<string, unknown>) => Promise<void>;
  }) => React.ReactNode;
}>(() => ({
  impl: () => null,
}));

// Mock auth context
const mockAuthContext = {
  user: { id: 'user-1' } as Record<string, unknown> | null,
  getUserRoles: () => [] as string[],
  // A secretary's grant is club-scoped — canManageShowSurface narrows on the
  // show's own club, matching is_trial_secretary(club) on the server. A fixture
  // with isSecretary and no scope is a user who cannot exist.
  userWithRoles: {
    databaseUserId: 'person-1',
    scopes: [
      {
        userId: 'user-1',
        roleId: 'secretary',
        scopeType: 'club',
        scopeId: 'club-1',
        createdAt: new Date(),
      },
    ],
  } as Record<string, unknown> | null,
  isSecretary: false,
  isAdmin: false,
  hasRole: vi.fn((...roles: unknown[]) => {
    void roles;
    return false;
  }),
  hasPermission: vi.fn(() => false),
  checkPermissionAsync: vi.fn().mockResolvedValue(false),
  refreshPermissions: vi.fn().mockResolvedValue(undefined),
  dbPermissions: [],
  rbacUserRoles: [],
  rbacScopedPermissions: [],
  rbacLoading: false,
  rbacError: null,
  rbacLastRefreshed: null,
  personId: 'person-1',
};
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => mockAuthContext,
}));
// Ringside admission has its own tests; the page is rendered here without a sync provider.
vi.mock('@/features/at-show/useHasRingsideStaffAccess', () => ({
  useHasRingsideStaffAccess: () => false,
}));
// The page's wait-list read has its own tests; only the places it answers with matter here.
let mockWaitlistPlaces: unknown[] = [];
vi.mock('@/components/shows/tabs/showEntries/useShowWaitlist', () => ({
  useShowWaitlist: () => ({
    waitlist: { entries: mockWaitlistPlaces },
    places: mockWaitlistPlaces,
    isLoading: false,
    error: null,
  }),
}));
vi.mock('@/features/entitlement/useEntitlement', () => ({
  useEntitlement: () => ({
    canAuthorizePremium: true,
    isTrusted: true,
    effective: null,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => {
    const rolesCold = mockAuthContext.rbacLoading && !mockAuthContext.userWithRoles;
    const isClubAdmin = mockAuthContext.hasRole('club_admin');
    const canManage = mockAuthContext.isSecretary || mockAuthContext.isAdmin || isClubAdmin;
    return {
      status: rolesCold ? 'resolving' : 'resolved',
      canManage,
      canOperate: canManage && (mockAuthContext.isSecretary || mockAuthContext.isAdmin),
      hasOperationalStaffRole: mockAuthContext.isSecretary || mockAuthContext.isAdmin,
      clubId: canManage ? 'club-1' : undefined,
    };
  },
}));

// Mock show query
let mockShow: Record<string, unknown> | null = {
  id: 'show-1',
  name: 'Bluegrass Classic',
  startDate: '2026-03-22',
  endDate: '2026-03-23',
  location: 'Louisville, KY',
  clubName: 'Bluegrass KC',
  clubId: 'club-1',
  events: ['Agility'],
  status: 'Upcoming',
};
let mockLoading = false;
// What `useShowsQuery` (the replica-backed show list) holds; null = [mockShow].
let mockReplicaShows: Array<Record<string, unknown>> | null = null;
let mockOffline = false;
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({
    show: mockLoading ? null : mockShow,
    isLoading: mockLoading,
    isOffline: mockOffline,
    hasData: !mockLoading && !!mockShow,
    showId: mockShow?.id,
    isFromCache: false,
  }),
}));

let mockShowEntriesLoading = false;
let mockShowEntriesError = false;
const refetchShowEntriesMock = vi.hoisted(() => vi.fn());
let mockShowEntries: Array<{
  id: string;
  show_id?: string;
  dog_id?: string;
  class_id?: string;
  entry_status?: string;
  check_in_status?: string;
  dog?: { owner?: { id?: string } | null } | null;
}> = [];
const showEntriesEnabledArgs: boolean[] = [];
vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByShowQuery: (_showId: string, enabled: boolean) => {
    showEntriesEnabledArgs.push(enabled);
    return {
      data: mockShowEntries,
      isLoading: mockShowEntriesLoading,
      isError: mockShowEntriesError,
      refetch: refetchShowEntriesMock,
    };
  },
  useSecretaryShowEntriesQuery: () => ({
    data: mockShowEntries,
    isLoading: mockShowEntriesLoading,
    isSuccess: !mockShowEntriesLoading && !mockShowEntriesError,
    isError: mockShowEntriesError,
    refetch: refetchShowEntriesMock,
  }),
}));

vi.mock('@/services/database/entries', async () => {
  const actual = await vi.importActual<typeof import('@/services/database/entries')>(
    '@/services/database/entries'
  );
  return {
    ...actual,
    getEntriesForShow: getEntriesForShowMock,
    // The manager Entries tab's own private read (MYK9-630 AC3). Nothing on
    // this page may call it any more; the tests below assert that.
    getEntriesByShow: getEntriesByShowMock,
  };
});

let mockDogs: Array<{ id: string; ownerId: string }> = [];
vi.mock('@/hooks/useOwnedDogs', () => ({
  useOwnedDogs: () => mockDogs,
}));

// Mock shows query
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsQuery: () => ({ data: mockReplicaShows ?? (mockShow ? [mockShow] : []) }),
  useShowQuery: () => ({
    data: undefined,
    isLoading: false,
    isPlaceholderData: false,
    isError: false,
  }),
  useUpdateShowMutation: () => ({ mutateAsync: updateShowMutationMock, isPending: false }),
  showQueryKeys: {
    detail: (showId: string) => ['shows', 'detail', showId],
    lists: () => ['shows', 'list'],
    byClub: (clubId: string) => ['shows', 'club', clubId],
    byStatus: (status: string) => ['shows', 'status', status],
    upcoming: () => ['shows', 'upcoming'],
  },
}));

vi.mock('@/features/premium/showStylePersistence', () => ({
  saveShowDraftStyle: (input: { show: Record<string, unknown>; style: string; ownerId: string }) =>
    saveShowDraftStyleMock(input),
}));

vi.mock('@/store/showStore', () => ({
  useShowStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      shows: showStoreState.shows,
      updateShow: updateShowLocallyMock,
    };
    return selector ? selector(state) : state;
  },
}));

vi.mock('@/services/database/judges', () => ({
  persistShowJudgeAssignments: vi.fn(async () => undefined),
  saveShowJudgeChanges: vi.fn(async () => undefined),
  fetchShowJudgesForPublish: vi.fn(async () => []),
}));

vi.mock('@/components/shows/ShowDetails/refreshShowBeforeSave', () => ({
  refreshShowBeforeSave: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/features/premium/waitForShowSync', () => ({
  waitForShowSync: vi.fn(async () => undefined),
}));
// MYK9-2244: a copy-only publish prints the server's current facts (the facts-only call).
vi.mock('@/features/premium/fetchPremium', () => ({
  fetchPremiumFacts: vi.fn(async () => {
    const premium = makeGeneratedPremium();
    return {
      ...premium,
      show: { ...premium.show, name: 'Server Name', address: '1 Server Rd' },
      trials: [
        {
          name: 'Saturday',
          date: '2026-03-22',
          startTime: null,
          eventNumber: '2026123401',
          type: 'Scent Work',
          maxTotalEntries: 40,
          judges: [
            { name: 'Fresh Judge', residence: 'Springfield, IL', classes: ['Container Novice'] },
          ],
          classes: [],
        },
      ],
    };
  }),
}));
vi.mock('@/features/experience/publishExperience', () => ({
  publishExperience: (args: unknown) => publishExperienceMock(args),
}));
vi.mock('@/features/premium/premiumPublishCoordinator', () => ({
  premiumPublishDraftKey: vi.fn(() => 'draft-intent-key'),
  runPremiumPublishOperation: (args: unknown) => runPremiumPublishOperationMock(args),
}));
vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: notificationsErrorMock,
    success: notificationsSuccessMock,
  },
}));
vi.mock('@/features/heritage/landing/HeritageLandingPage', () => ({
  HeritageLandingPage: ({ show }: { show: { style?: string | null } }) => (
    <div data-testid="heritage-landing">{show.style}</div>
  ),
}));
vi.mock('@/features/headline/landing/HeadlineLandingPage', () => ({
  HeadlineLandingPage: ({ show }: { show: { style?: string | null } }) => (
    <div data-testid="headline-landing">{show.style}</div>
  ),
}));
vi.mock('@/features/monogram/landing/MonogramLandingPage', () => ({
  MonogramLandingPage: ({
    show,
    entryPendingReason,
  }: {
    show: { style?: string | null };
    entryPendingReason?: string | undefined;
  }) => (
    <div data-testid="monogram-landing" data-entry-pending-reason={String(entryPendingReason)}>
      {show.style}
    </div>
  ),
}));
vi.mock('@/features/banner/landing/BannerLandingPage', () => ({
  BannerLandingPage: ({ show }: { show: { style?: string | null } }) => (
    <div data-testid="banner-landing">{show.style}</div>
  ),
}));

// Mock navigation performance
vi.mock('@/hooks/useNavigationPerformance', () => ({
  useNavigationPerformance: () => ({ endNavigation: vi.fn() }),
}));

vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced', queueSize: 0 }),
}));

// Mock trial store
let mockTrials: Array<Record<string, unknown>> = [];
let mockTrialClasses: Record<string, Array<Record<string, unknown>>> = {};
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (selector: (s: Record<string, unknown>) => unknown) => {
    const state = {
      trials: mockTrials,
      trialClasses: mockTrialClasses,
      loadTrials: vi.fn(),
      loadTrialClasses: vi.fn(),
    };
    return selector(state);
  },
}));

// Mock heavy child components
vi.mock('@/components/shows/overview/MoreFromClub', () => ({ MoreFromClub: () => null }));
vi.mock('@/components/panels/edit/ShowEditPanel', () => ({
  ShowEditPanel: (props: { onSave: (data: Record<string, unknown>) => Promise<void> }) =>
    showEditPanelMock.impl(props),
}));
vi.mock('@/features/delete/DeleteObjectDialog', () => ({
  DeleteObjectDialog: () => null,
}));
// Mock tab content components
// The card above the tabs has its own tests; it reads the entry stores this page test stubs.
vi.mock('@/components/shows/ShowDetails/ExhibitorStateCard', () => ({
  ExhibitorStateCard: () => null,
}));
// Which tab opens is this page's job; what Results reads has its own tests.
vi.mock('@/components/shows/tabs/showResults/YourShowResults', () => ({
  YourShowResults: () => null,
}));
vi.mock('@/components/results/ShowResultsTab', () => ({ ShowResultsTab: () => null }));
vi.mock('@/components/shows/tabs/MyEntriesTab', () => ({
  MyEntriesTab: () => <div data-testid="my-entries-tab">MyEntriesTab</div>,
}));
vi.mock('@/features/show-map/useShowAttention', () => ({
  useShowAttention: () => ({
    items: [],
    count: 0,
    incomplete: false,
    countLabel: '0',
    urgentIncidents: 0,
    blockerCount: 0,
  }),
}));
vi.mock('@/features/show-map/ShowMapTab', () => ({
  default: ({ canManageShow }: { canManageShow: boolean }) => (
    <div data-testid="show-map-tab" data-can-manage={String(canManageShow)}>
      ShowMapTab
    </div>
  ),
}));
vi.mock('@/components/shows/EntryList', () => ({
  EntryList: () => <div data-testid="entry-list">EntryList</div>,
}));

// Mock shared primitives to pass through
vi.mock('@/components/common/PageShell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="page-shell">{children}</div>
  ),
}));
vi.mock('@/components/common/PageHeader', () => ({
  PageHeader: () => <div data-testid="page-header" />,
}));
vi.mock('@/components/common/NotFoundState', () => ({
  NotFoundState: () => <div data-testid="not-found">Show Not Found</div>,
}));
vi.mock('@/components/common/LoadingSkeleton', () => ({
  LoadingSkeleton: () => <div data-testid="loading-skeleton" className="animate-pulse" />,
}));

/** The live URL, for the redirect assertions — outside <Routes> so it survives every hop. */
function PageLocationProbe() {
  const location = useLocation();
  return (
    <span data-testid="page-location">{`${location.pathname}${location.search}${location.hash}`}</span>
  );
}

const SHOW_UUID = 'dededede-0000-0000-0000-000000000010';

function renderPage(showId = 'show-1', subPath = '', query = '') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/shows/${showId}${subPath}${query}`]}>
        <PageLocationProbe />
        <Routes>
          <Route path="/shows/:id" element={<ShowDetailsPage />}>
            <Route path="entries" element={<div data-testid="canonical-entries-child" />} />
            <Route path="about" element={<div data-testid="canonical-about-child" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...rendered, queryClient: qc };
}

/** The exhibitor header's secondary actions live behind one menu (MYK9-3462). */
function openShowMenu() {
  fireEvent.click(screen.getByRole('button', { name: /^Show actions for/ }));
  return screen;
}

/** A menu item, or null when it (or the whole menu) is not offered. */
function queryShowMenuItem(name: string | RegExp) {
  if (!screen.queryByRole('button', { name: /^Show actions for/ })) return null;
  return openShowMenu().queryByRole('menuitem', { name });
}

function seedOwnedEntry(overrides: Partial<(typeof mockShowEntries)[number]> = {}): void {
  mockDogs = [{ id: 'dog-1', ownerId: 'person-1' }];
  mockShowEntries = [
    {
      id: 'entry-1',
      show_id: 'show-1',
      dog_id: 'dog-1',
      class_id: 'class-1',
      entry_status: 'confirmed',
      ...overrides,
    },
  ];
}

function makeGeneratedPremium(style: 'heritage' = 'heritage') {
  return {
    org: 'AKC',
    style,
    templateId: null,
    show: {
      name: 'Bluegrass Classic',
      startDate: '2026-03-22',
      endDate: '2026-03-23',
      venue: 'Louisville',
      entryOpenDate: null,
      entryCloseDate: null,
      preEntryFee: 25,
      dayOfFee: 30,
      acceptChecks: false,
      acceptCash: false,
    },
    club: { name: 'Bluegrass KC', logoUrl: null },
    secretary: { name: null, email: null, phone: null, mailingAddress: null },
    officials: { chairman: null, steward: null },
    trials: [
      {
        name: 'Trial 1',
        date: '2026-03-22',
        startTime: null,
        eventNumber: '20260001',
        type: 'Scent Work',
        judges: [{ name: 'Stale Judge', classes: ['Exterior'] }],
        classes: [],
      },
    ],
    supplemental: {
      vetClinic: null,
      accommodations: [],
      hospitalityNotes: 'Coffee provided.',
      awardsDescription: null,
      additionalNotes: null,
    },
    narratives: {
      showHours: 'Doors open at 7:00 AM.',
      trialInformation: 'Trial briefing at 8:00 AM.',
    },
  };
}

describe('ShowDetailsPage', () => {
  // The mock show runs 2026-03-22 and 23, so the page is read before it: a finished show opens on
  // Results instead.
  afterEach(() => {
    vi.useRealTimers();
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T12:00:00Z'));
  });
  beforeEach(() => {
    mockShow = {
      id: 'show-1',
      name: 'Bluegrass Classic',
      startDate: '2026-03-22',
      endDate: '2026-03-23',
      location: 'Louisville, KY',
      clubName: 'Bluegrass KC',
      clubId: 'club-1',
      events: ['Agility'],
      status: 'Upcoming',
      entryOpenDate: '2026-01-01',
      entryCloseDate: '2027-12-31',
      onlineEntriesEnabled: true,
    };
    mockLoading = false;
    mockReplicaShows = null;
    mockOffline = false;
    mockShowEntries = [];
    mockShowEntriesLoading = false;
    mockShowEntriesError = false;
    refetchShowEntriesMock.mockReset();
    getEntriesForShowMock.mockResolvedValue({ data: [], error: null });
    getEntriesByShowMock.mockReset();
    getEntriesByShowMock.mockResolvedValue({ data: [], error: null, resultsReadComplete: true });
    mockAuthContext.rbacLoading = false;
    mockDogs = [];
    mockTrials = [];
    mockTrialClasses = {};
    mockAuthContext.user = { id: 'user-1' };
    mockAuthContext.userWithRoles = {
      databaseUserId: 'person-1',
      scopes: [
        {
          userId: 'user-1',
          roleId: 'secretary',
          scopeType: 'club',
          scopeId: 'club-1',
          createdAt: new Date(),
        },
      ],
    };
    mockAuthContext.isSecretary = false;
    mockAuthContext.isAdmin = false;
    mockAuthContext.hasRole.mockReturnValue(false);
    publishExperienceMock.mockReset();
    runPremiumPublishOperationMock.mockReset();
    runPremiumPublishOperationMock.mockImplementation(
      async (operation: { createPremium: () => Promise<unknown> }) => operation.createPremium()
    );
    updateShowLocallyMock.mockReset();
    updateShowMutationMock.mockReset();
    saveShowDraftStyleMock.mockReset();
    showStoreState.shows = [];
    notificationsSuccessMock.mockReset();
    notificationsErrorMock.mockReset();
    updateShowLocallyMock.mockImplementation(
      async (id: string, updates: Record<string, unknown>) => ({
        ...mockShow,
        ...updates,
        id,
      })
    );
    updateShowMutationMock.mockResolvedValue({ ...mockShow });
    saveShowDraftStyleMock.mockResolvedValue(undefined);
    showEditPanelMock.impl = () => null;
  });

  it('renders the show header with the show name', () => {
    seedOwnedEntry();
    renderPage();
    expect(screen.getByText('Bluegrass Classic')).toBeInTheDocument();
  });

  it('renders exhibitor tabs: My Entries, Schedule, Results, Show Info', () => {
    seedOwnedEntry();
    renderPage();
    expect(
      screen.getAllByRole('tab').map(tab => tab.textContent?.replace(/(\d+\+?|\?)$/, '').trim())
    ).toEqual(['My Entries', 'Schedule', 'Results', 'Show Info']);
    expect(screen.queryByRole('tab', { name: /Overview/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Trials/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Classes/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /My Entries/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /My Stats/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /Results/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Show Map/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /^Entry Forms$/ })).toBeNull();
  });

  it.each([
    ['?tab=overview', '?tab=info', /Show Info/],
    ['?tab=details', '?tab=info', /Show Info/],
    ['?tab=details#classes', '?tab=schedule#classes', /Schedule/],
    ['?tab=trials', '?tab=schedule#trials', /Schedule/],
    ['?tab=classes', '?tab=schedule#classes', /Schedule/],
    ['#classes', '?tab=schedule#classes', /Schedule/],
  ])('sends an old exhibitor %s link to its tab', async (old, landed, tabName) => {
    // jsdom has no scrollIntoView; Schedule scrolls to `#trials` / `#classes`.
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    seedOwnedEntry();
    renderPage('show-1', '', old);
    await waitFor(() =>
      expect(screen.getByTestId('page-location')).toHaveTextContent(`/shows/show-1${landed}`)
    );
    expect(screen.getByRole('tab', { name: tabName })).toHaveAttribute('aria-selected', 'true');
  });

  it.each([
    ['before the show', '2026-03-01T12:00:00Z', /My Entries/],
    ['once it is over', '2026-04-01T12:00:00Z', /Results/],
  ])('opens an entrant %s on the right tab', (_, now, name) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    try {
      seedOwnedEntry();
      renderPage();
      const tab = screen.getByRole('tab', { name });
      expect(tab.closest('[data-state="active"], [aria-selected="true"]')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the exhibitor tabs while entry defaulting is loading', () => {
    mockShowEntriesLoading = true;
    renderPage();
    expect(screen.queryByRole('tab', { name: /Schedule/ })).toBeNull();
    expect(document.querySelector('[class*="animate-pulse"]')).toBeInTheDocument();
  });

  it('keeps the public landing available without treating a failed entry read as zero', () => {
    mockShowEntriesError = true;
    renderPage();

    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByText("We couldn't load your entries. Please try again.")).toBeNull();
    expect(screen.queryByText('My Entries 0')).toBeNull();
  });

  it('preserves the anonymous public landing when the entry read fails', () => {
    mockAuthContext.user = null;
    mockAuthContext.userWithRoles = null;
    mockShowEntriesError = true;

    renderPage();

    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByText('My Entries 0')).toBeNull();
  });

  it('renders the default Monogram landing when user has no entries', () => {
    renderPage();
    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Overview/ })).toBeNull();
  });

  it('gives someone with only a waitlist place the show page, not the public one', () => {
    mockWaitlistPlaces = [{ id: 'w-1' }];
    renderPage();
    expect(screen.queryByTestId('monogram-landing')).toBeNull();
    mockWaitlistPlaces = [];
  });

  it('shows Add Entry when an owned dog has an active entry', () => {
    mockDogs = [{ id: 'dog-1', ownerId: 'person-1' }];
    mockShowEntries = [
      {
        id: 'entry-1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-1',
        entry_status: 'confirmed',
      },
    ];
    renderPage();
    expect(openShowMenu().getByRole('menuitem', { name: 'Add entry' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /My Entries/ })).toHaveTextContent('1');
  });

  it('uses the canonical entry owner when the independent dog store is cold', () => {
    mockShowEntries = [
      {
        id: 'entry-1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-1',
        entry_status: 'confirmed',
        dog: { owner: { id: 'person-1' } },
      },
    ];

    renderPage();

    expect(screen.getByRole('tab', { name: /My Entries/ })).toHaveTextContent('1');
    expect(screen.queryByTestId('monogram-landing')).toBeNull();
  });

  it('keeps My Entries on a cold offline boot, where only the device-cached person id is known', () => {
    // The people lookup behind `databaseUserId` is network-only; offline it never answers, but
    // the cached pairing (`personId`) does. Keying ownership on the lookup alone dropped an
    // exhibitor with a full replica onto the public landing (MYK9-2819).
    mockAuthContext.userWithRoles = { scopes: [] };
    mockDogs = [{ id: 'dog-1', ownerId: 'person-1' }];
    mockShowEntries = [
      {
        id: 'entry-1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-1',
        entry_status: 'confirmed',
      },
    ];

    renderPage();

    expect(screen.getByRole('tab', { name: /My Entries/ })).toHaveTextContent('1');
    expect(screen.queryByTestId('monogram-landing')).toBeNull();
  });

  it('keeps pulled or scratched owned entries visible as history without an active-entry CTA', () => {
    mockDogs = [{ id: 'dog-1', ownerId: 'person-1' }];
    mockShowEntries = [
      {
        id: 'entry-1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-1',
        check_in_status: 'pulled',
      },
      {
        id: 'entry-2',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-2',
        entry_status: 'scratched',
      },
    ];
    renderPage();
    expect(screen.getByRole('tab', { name: /My Entries/ })).toHaveTextContent('2');
    expect(queryShowMenuItem('Add entry')).toBeNull();
  });

  // MYK9-387: the badge counts the exhibitor's whole entry HISTORY for this
  // show — terminal states included — minus the dead move-up source row. The
  // run-schedule header on the tab counts only runnable entries and says so;
  // see MyEntriesTab.countReconciliation.test.tsx for both figures together.
  it('counts withdrawn and promotion-expired entries in the My Entries badge, but not the dead move-up source', () => {
    mockDogs = [{ id: 'dog-1', ownerId: 'person-1' }];
    mockShowEntries = [
      {
        id: 'e1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-1',
        entry_status: 'confirmed',
      },
      {
        id: 'e2',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-2',
        entry_status: 'withdrawn',
      },
      {
        id: 'e3',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-3',
        entry_status: 'promotion-expired',
      },
      { id: 'e4', show_id: 'show-1', dog_id: 'dog-1', class_id: 'class-4', entry_status: 'moved' },
      {
        id: 'e5',
        show_id: 'show-1',
        dog_id: 'dog-1',
        class_id: 'class-5',
        entry_status: 'confirmed',
      },
    ];
    renderPage();
    expect(screen.getByRole('tab', { name: /My Entries/ })).toHaveTextContent('4');
  });

  it('renders the default public landing for unauthenticated users', () => {
    mockAuthContext.user = null;
    renderPage();
    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Overview/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Show Map/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /My Entries/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /My Stats/ })).toBeNull();
  });

  it('lets entry eligibility flip when the opening day passes while the landing stays open', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      vi.setSystemTime(new Date('2026-11-18T12:00:00Z'));
      mockAuthContext.user = null;
      mockAuthContext.userWithRoles = null;
      mockShow = { ...mockShow, entryOpenDate: '2026-11-20', entryCloseDate: '2027-12-31' };
      renderPage();
      expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
        'data-entry-pending-reason',
        'not_yet_open'
      );

      act(() => {
        vi.advanceTimersByTime(60 * 60 * 1000);
      });
      expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
        'data-entry-pending-reason',
        'not_yet_open'
      );

      // Each wake re-renders (and so re-arms the next timeout) only once React flushes, so
      // step a day at a time rather than jumping past the chain in one advance.
      for (let day = 0; day < 4; day += 1) {
        act(() => {
          vi.advanceTimersByTime(24 * 60 * 60 * 1000);
        });
      }
      expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
        'data-entry-pending-reason',
        'undefined'
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders NotFoundState when show does not exist', () => {
    mockShow = null;
    renderPage('nonexistent');
    expect(screen.getByText(/Not Found/)).toBeInTheDocument();
  });

  // MYK9-779: the page fell back to the replica-backed show list whenever the
  // detail read had no row, so a guest saw a draft (or a show deleted on the
  // server since it was cached) that anon RLS never returns.
  it("a guest gets Not Found, not the replica's copy, when the server has no such show", () => {
    mockAuthContext.user = null;
    mockAuthContext.userWithRoles = null;
    mockReplicaShows = [{ ...mockShow, status: 'draft' }];
    mockShow = null;
    renderPage();
    expect(screen.getByTestId('not-found')).toBeInTheDocument();
    expect(screen.queryByTestId('monogram-landing')).not.toBeInTheDocument();
  });

  // MYK9-783: the trial and class lists came from the device's trial store for
  // a guest too, so trials and classes an earlier signed-in session cached (a
  // draft's, or since deleted on the server) reached the guest's tabs.
  it("a guest's trials and classes are the server's, never the device trial store", () => {
    mockAuthContext.user = null;
    mockAuthContext.userWithRoles = null;
    mockTrials = [{ id: 'trial-stale', showId: 'show-1', trialDate: '2026-03-22', name: 'T' }];
    mockTrialClasses = {
      'trial-stale': [{ id: 'class-stale', element: 'Container', level: 'Novice' }],
    };
    // A management URL is the one place a guest meets the tabbed body (the
    // route then sends them back); the server returns this show no classes.
    renderPage('show-1', '/entries');
    expect(screen.getByTestId('show-header')).toBeInTheDocument();
    expect(queryShowMenuItem(/see classes/i)).toBeNull();
  });

  it("offline, a guest is told the show needs a connection, not shown the replica's copy", () => {
    mockAuthContext.user = null;
    mockAuthContext.userWithRoles = null;
    mockReplicaShows = [{ ...mockShow }];
    mockShow = null;
    mockOffline = true;
    renderPage();
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
    expect(screen.queryByTestId('not-found')).not.toBeInTheDocument();
    expect(screen.queryByTestId('monogram-landing')).not.toBeInTheDocument();
  });

  // Owner decision: a ringside passcode session (an anonymous auth user) is a
  // guest on this public page. It used to keep the replica path, so on a
  // shared device it saw a previous secretary's draft.
  it("a passcode session gets Not Found, not the replica's copy, when the server has no such show", () => {
    mockAuthContext.user = { id: 'anon-1', is_anonymous: true };
    mockAuthContext.userWithRoles = null;
    mockReplicaShows = [{ ...mockShow, status: 'draft' }];
    mockShow = null;
    renderPage();
    expect(screen.getByTestId('not-found')).toBeInTheDocument();
    expect(screen.queryByTestId('monogram-landing')).not.toBeInTheDocument();
  });

  it("a passcode session's trials and classes are the server's, never the device trial store", () => {
    mockAuthContext.user = { id: 'anon-1', is_anonymous: true };
    mockAuthContext.userWithRoles = null;
    mockTrials = [{ id: 'trial-stale', showId: 'show-1', trialDate: '2026-03-22', name: 'T' }];
    mockTrialClasses = {
      'trial-stale': [{ id: 'class-stale', element: 'Container', level: 'Novice' }],
    };
    renderPage('show-1', '/entries');
    expect(screen.getByTestId('show-header')).toBeInTheDocument();
    expect(queryShowMenuItem(/see classes/i)).toBeNull();
  });

  it('a signed-in viewer still falls back to the replica-backed show list', () => {
    mockReplicaShows = [{ ...mockShow }];
    mockShow = null;
    renderPage();
    expect(screen.queryByTestId('not-found')).not.toBeInTheDocument();
  });

  it('renders loading skeleton while loading', () => {
    mockLoading = true;
    const { container } = renderPage();
    expect(container.querySelector('[class*="animate-pulse"]')).toBeInTheDocument();
  });

  it('does not show the product-detail entry button for public users with no entries', () => {
    renderPage();
    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enter This Show' })).not.toBeInTheDocument();
  });

  it('renders the public landing when loaded trials have no classes', () => {
    mockTrials = [
      {
        id: 'trial-1',
        showId: 'show-1',
        trialDate: '2026-03-22',
        trialNumber: '1',
        name: 'Trial 1',
      },
    ];
    mockTrialClasses = { 'trial-1': [] };

    renderPage();

    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('show-header')).not.toBeInTheDocument();
  });

  it('surfaces a "See classes" deep-link in the hero when the show has classes (UX-P2-04)', () => {
    seedOwnedEntry();
    mockTrials = [
      {
        id: 'trial-1',
        showId: 'show-1',
        trialDate: '2026-03-22',
        trialNumber: '1',
        name: 'Trial 1',
      },
    ];
    mockTrialClasses = { 'trial-1': [{ id: 'class-1', element: 'Container', level: 'Novice' }] };

    renderPage();

    const menu = openShowMenu();
    expect(menu.getByRole('menuitem', { name: /see classes/i })).toBeInTheDocument();
    // Still alongside the entry action: the deep-link is additive.
    expect(menu.getByRole('menuitem', { name: 'Add entry' })).toBeInTheDocument();
  });

  it('omits the "See classes" link when the show has no classes assigned', () => {
    seedOwnedEntry();
    mockTrials = [
      {
        id: 'trial-1',
        showId: 'show-1',
        trialDate: '2026-03-22',
        trialNumber: '1',
        name: 'Trial 1',
      },
    ];
    mockTrialClasses = { 'trial-1': [] };

    renderPage();

    expect(queryShowMenuItem(/see classes/i)).toBeNull();
  });

  it('shows "Add Entry" button when user has entries and entries are open', () => {
    seedOwnedEntry();
    renderPage();
    expect(openShowMenu().getByRole('menuitem', { name: 'Add entry' })).toBeInTheDocument();
  });

  it('shows "View Entry" button when user has entries and entries are closed', () => {
    mockShow = {
      ...mockShow,
      entryOpenDate: '2020-01-01',
      entryCloseDate: '2020-12-31',
    };
    seedOwnedEntry();
    renderPage();
    expect(openShowMenu().getByRole('menuitem', { name: 'View entry' })).toBeInTheDocument();
  });

  it('shows no action button when entries are closed and user has no entries', () => {
    mockShow = {
      ...mockShow,
      entryOpenDate: '2020-01-01',
      entryCloseDate: '2020-12-31',
    };
    renderPage();
    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enter This Show' })).not.toBeInTheDocument();
    expect(queryShowMenuItem('Add entry')).toBeNull();
  });

  it('does not render a separate Premium List edit button for show managers', () => {
    mockAuthContext.isSecretary = true;
    mockShow = {
      ...mockShow,
      organization: 'AKC',
    };

    renderPage();

    // Positive control that the MANAGER shell rendered at all -- otherwise the
    // absence below would pass on any page. It used to be the `...` trigger,
    // which MYK9-630 phase 1 deleted, then the section nav, which phase 2 did.
    expect(screen.getByRole('tab', { name: /^Entry Forms/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /premium list/i })).toBeNull();
  });

  it('holds the show-wide entries read for staff until their own entries have loaded (MYK9-2975)', () => {
    // A manager's page reads the secretary query; the show-wide read is a second copy of every
    // entry, and on a cold device it competed with the first for bandwidth.
    mockAuthContext.isSecretary = true;
    mockShowEntriesLoading = true;
    showEntriesEnabledArgs.length = 0;

    const { unmount } = renderPage(SHOW_UUID);
    expect(showEntriesEnabledArgs.length).toBeGreaterThan(0);
    expect(showEntriesEnabledArgs.every(enabled => enabled === false)).toBe(true);
    unmount();

    mockShowEntriesLoading = false;
    showEntriesEnabledArgs.length = 0;
    renderPage(SHOW_UUID);
    expect(showEntriesEnabledArgs.at(-1)).toBe(true);
  });

  it('holds the show-wide entries read while the viewer roles are still resolving (MYK9-2975)', () => {
    mockAuthContext.rbacLoading = true;
    mockAuthContext.userWithRoles = null;
    showEntriesEnabledArgs.length = 0;

    renderPage(SHOW_UUID);

    expect(showEntriesEnabledArgs.length).toBeGreaterThan(0);
    expect(showEntriesEnabledArgs.every(enabled => enabled === false)).toBe(true);
  });

  it('reads the show-wide entries at once for a viewer who does not manage the show (MYK9-2975)', () => {
    mockShowEntriesLoading = true;
    showEntriesEnabledArgs.length = 0;

    renderPage(SHOW_UUID);

    expect(showEntriesEnabledArgs.at(-1)).toBe(true);
  });

  it('keeps show manager status in the show header, with no overflow menu beside it', () => {
    mockAuthContext.isSecretary = true;

    renderPage();

    const header = screen.getByRole('heading', { level: 1 }).closest('div[class*="sticky"]');
    expect(header).toHaveTextContent('Upcoming');
    // MYK9-630 deleted the `...` menu that used to share this slot; the one
    // actions surface is the app header's Actions button.
    expect(screen.queryByRole('button', { name: /more show actions/i })).toBeNull();
  });

  it('gives a manager ONE row of six tabs and no standalone page links (MYK9-957)', () => {
    // MYK9-630 phase 2 (Richard: "there are 11 or more and difficult to tell if
    // they are tabs or links or buttons"). The five-link row above the old
    // six-tab strip is deleted: Show Desk, Entry Management, Reports, Results
    // and Submit Results are tabs now, not links beside tabs.
    mockAuthContext.isSecretary = true;

    renderPage();

    expect(
      screen.getAllByRole('tab').map(tab => tab.textContent?.replace(/(\d+\+?|\?)$/, '').trim())
    ).toEqual(['Show Desk', 'Needs Attention', 'Entry Forms', 'Finish', 'Reports', 'Details']);
    expect(screen.queryByTestId('canonical-show-management-nav')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /show management section/i })).toBeNull();
    for (const label of ['Show Desk', 'Entry Management', 'Reports', 'Finish', 'Submit Results']) {
      expect(screen.queryByRole('link', { name: label })).toBeNull();
    }
  });

  it('keeps all six tabs in one tab row that never scrolls sideways (MYK9-1729)', () => {
    mockAuthContext.isSecretary = true;

    renderPage();

    // Geometry at 375/768/1280 is measured in a real browser (MYK9-1729); jsdom has no layout, so
    // this pins the structure: one tablist, every tab in it, and no scroll container around them.
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(6);
    const list = tabs[0].closest('[role="tablist"]');
    expect(list).not.toBeNull();
    expect(tabs.every(tab => tab.closest('[role="tablist"]') === list)).toBe(true);
    // Below lg nothing scrolls; the lg-prefixed scroller is the desktop strip.
    expect(list).not.toHaveClass('overflow-x-auto');
  });

  it('hides the management tabs from exhibitors with entries', () => {
    seedOwnedEntry();
    renderPage();

    expect(screen.queryByTestId('canonical-show-management-nav')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Reports$/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /^My Entries/ })).toBeInTheDocument();
  });

  it('does not expose preview public page or manage in workbench destinations for managers', () => {
    mockAuthContext.isSecretary = true;

    renderPage();

    // There is no menu left to open: Edit and Delete moved into the Show Edit
    // panel's own surface, Preview moved to the Overview landing card.
    expect(screen.queryByRole('button', { name: /more show actions/i })).toBeNull();
    expect(screen.getByRole('tab', { name: /^Entry Forms/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /preview public page/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /manage in workbench/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /manage in workbench/i })).not.toBeInTheDocument();
  });

  // Regression: the Show Desk publish exception links to #setup-publish-premium. The cards' one
  // home is the Details tab (MYK9-1683), so the link must land there with its anchor intact, not on
  // the Show Desk where nothing carries that id any more.
  it.each(['setup-publish', 'setup-publish-premium', 'setup-publish-landing'])(
    'sends a manager arriving at #%s to the Details tab',
    async anchor => {
      mockAuthContext.isSecretary = true;

      renderPage('show-1', '', `#${anchor}`);

      expect(await screen.findByTestId('canonical-about-child')).toBeInTheDocument();
      expect(screen.getByTestId('page-location')).toHaveTextContent(
        `/shows/show-1/about#${anchor}`
      );
    }
  );

  it('renders canonical child sections instead of styled landing for direct management URLs', () => {
    mockAuthContext.user = null;
    mockAuthContext.userWithRoles = null;
    mockShow = {
      ...mockShow,
      style: 'headline',
    };

    renderPage('show-1', '/entries');

    expect(screen.queryByTestId('headline-landing')).not.toBeInTheDocument();
    expect(screen.getByTestId('canonical-entries-child')).toBeInTheDocument();
  });

  it('pauses manager entry-derived counts when secretary entries fail to load', async () => {
    mockAuthContext.isSecretary = true;
    mockShowEntries = [
      { id: 'replicated-entry-1', show_id: 'show-1', class_id: 'class-1' },
      { id: 'replicated-entry-2', show_id: 'show-1', class_id: 'class-1' },
    ];
    mockShowEntriesError = true;
    mockTrials = [
      {
        id: 'trial-1',
        showId: 'show-1',
        trialDate: '2026-03-22',
        trialNumber: '1',
        name: 'Trial 1',
      },
    ];
    mockTrialClasses = {
      'trial-1': [{ id: 'class-1', element: 'Container', level: 'Novice' }],
    };

    renderPage('show-1', '/entries');

    expect(await screen.findAllByText("Couldn't load entry counts.")).toHaveLength(1);
    // The Entries tab carries the one-line header, not the hero with its quick-info cards; with the
    // counts unavailable it names no count at all, so there is no false zero either.
    expect(screen.queryByText(/^\d+ entr(y|ies)$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Total Entries0')).not.toBeInTheDocument();
    expect(screen.queryByTestId('show-map-tab')).not.toBeInTheDocument();
    // The exhibitor's fee strip (QuickInfoCards) never shows on the secretary's Entry Forms page.
    expect(screen.queryByText('Payment Methods')).not.toBeInTheDocument();
    expect(screen.queryByText('Entry Fee')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Entry Forms$/ })).toBeInTheDocument();
  });

  it('uses the published experience style for public landing selection', () => {
    mockShow = {
      ...mockShow,
      style: 'poster',
      experienceIsPublished: true,
      experiencePublishedStyle: 'heritage',
    };

    renderPage();

    expect(screen.getByTestId('heritage-landing')).toHaveTextContent('heritage');
  });

  it('renders the Headline public landing for public visitors', () => {
    mockShow = {
      ...mockShow,
      style: 'headline',
    };

    renderPage();

    expect(screen.getByTestId('headline-landing')).toHaveTextContent('headline');
  });

  it('renders the Monogram public landing when style is explicit monogram', () => {
    mockShow = {
      ...mockShow,
      style: 'monogram',
    };

    renderPage();

    expect(screen.getByTestId('monogram-landing')).toHaveTextContent('monogram');
  });

  it('routes Banner-style shows to the dedicated BannerLandingPage', () => {
    mockShow = {
      ...mockShow,
      style: 'banner',
    };

    renderPage();

    expect(screen.getByTestId('banner-landing')).toHaveTextContent('banner');
    expect(screen.queryByTestId('monogram-landing')).toBeNull();
  });

  it('renders the Monogram public landing for shows with style=null', () => {
    mockShow = {
      ...mockShow,
      style: null,
      landing_style: null,
    };

    renderPage();

    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('heritage-landing')).toBeNull();
    expect(screen.queryByTestId('headline-landing')).toBeNull();
  });

  it('renders the Monogram public landing for shows with style="default"', () => {
    mockShow = {
      ...mockShow,
      style: 'default',
    };

    renderPage();

    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
  });

  it('renders the tabbed UI for an authenticated exhibitor with entries, even on a styled show', () => {
    mockShow = {
      ...mockShow,
      style: 'headline',
    };
    seedOwnedEntry();

    renderPage();

    expect(screen.queryByTestId('headline-landing')).toBeNull();
    expect(screen.getByTestId('show-header')).toBeInTheDocument();
  });

  it('renders the tabbed UI for an authenticated exhibitor with entries on a default-style show', () => {
    mockShow = {
      ...mockShow,
      style: null,
      landing_style: null,
    };
    seedOwnedEntry();

    renderPage();

    expect(screen.queryByTestId('monogram-landing')).toBeNull();
    expect(screen.getByTestId('show-header')).toBeInTheDocument();
  });

  it('leaves the saved toast to the edit panel so a save confirms once', async () => {
    const user = userEvent.setup();
    mockAuthContext.isSecretary = true;
    showEditPanelMock.impl = ({ onSave }) => (
      <button
        onClick={() =>
          onSave({
            name: 'Bluegrass Classic Renamed',
            status: 'upcoming',
            organization: 'AKC',
            clubId: 'club-1',
            startDate: '2026-03-22',
            endDate: '2026-03-23',
            assignedJudges: [],
          })
        }
      >
        save mocked edit panel
      </button>
    );

    renderPage();

    await user.click(screen.getByRole('button', { name: /save mocked edit panel/i }));

    // The toast is EditPanelWrapper's now (see ShowEditPanel.saveToast.test);
    // the page firing its own would confirm every save twice.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /save mocked edit panel/i })).toBeEnabled()
    );
    expect(notificationsSuccessMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/saved|updated/i)
    );
  });

  it('keeps the acknowledged preview local without rewriting cold-query readers', async () => {
    const user = userEvent.setup();
    mockAuthContext.isSecretary = true;
    mockShow = { ...mockShow, style: 'monogram' };

    const { queryClient } = renderPage('show-1', '', '?preview=public');
    queryClient.setQueryData(['shows', 'detail', 'show-1'], mockShow);
    queryClient.setQueryData(['shows', 'list'], [mockShow]);
    queryClient.setQueryData(['shows', 'club', 'club-1'], [mockShow]);
    queryClient.setQueryData(['shows', 'status', 'Upcoming'], [mockShow]);
    queryClient.setQueryData(['shows', 'upcoming'], [mockShow]);

    await user.click(screen.getByRole('radio', { name: 'Heritage' }));
    await user.click(screen.getByRole('button', { name: 'Save style' }));

    await waitFor(() => expect(screen.getByText('Current: Heritage')).toBeInTheDocument());
    expect(screen.getByTestId('heritage-landing')).toHaveTextContent('heritage');
    expect(saveShowDraftStyleMock).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'user-1', style: 'heritage' })
    );
    expect(queryClient.getQueryData(['shows', 'detail', 'show-1'])).toMatchObject({
      style: 'monogram',
    });
    expect(
      queryClient.getQueryData<Array<{ id: string; style?: string }>>(['shows', 'list'])
    ).toEqual([expect.objectContaining({ id: 'show-1', style: 'monogram' })]);
    expect(
      queryClient.getQueryData<Array<{ id: string; style?: string }>>(['shows', 'club', 'club-1'])
    ).toEqual([expect.objectContaining({ id: 'show-1', style: 'monogram' })]);
    expect(
      queryClient.getQueryData<Array<{ id: string; style?: string }>>([
        'shows',
        'status',
        'Upcoming',
      ])
    ).toEqual([expect.objectContaining({ id: 'show-1', style: 'monogram' })]);
  });

  it('keeps warm React Query readers untouched until normal sync completes', async () => {
    const user = userEvent.setup();
    mockAuthContext.isSecretary = true;
    mockShow = { ...mockShow, style: 'monogram' };

    const { queryClient } = renderPage('show-1', '', '?preview=public');
    queryClient.setQueryData(['shows', 'detail', 'show-1'], mockShow);
    queryClient.setQueryData(['shows', 'list'], [mockShow]);

    await user.click(screen.getByRole('radio', { name: 'Heritage' }));
    await user.click(screen.getByRole('button', { name: 'Save style' }));

    await waitFor(() => expect(screen.getByText('Current: Heritage')).toBeInTheDocument());
    expect(screen.getByTestId('heritage-landing')).toHaveTextContent('heritage');
    expect(queryClient.getQueryData(['shows', 'detail', 'show-1'])).toMatchObject({
      style: 'monogram',
    });
    expect(
      queryClient.getQueryData<Array<{ id: string; style?: string }>>(['shows', 'list'])
    ).toEqual([expect.objectContaining({ id: 'show-1', style: 'monogram' })]);
  });

  it('publishes experience after saving draft show changes when requested', async () => {
    const user = userEvent.setup();
    const invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const setQueryDataSpy = vi.spyOn(QueryClient.prototype, 'setQueryData');
    mockAuthContext.isSecretary = true;
    showEditPanelMock.impl = ({ onSave }) => (
      <button
        onClick={() =>
          onSave({
            name: 'Bluegrass Classic Renamed',
            status: 'draft',
            organization: 'AKC',
            clubId: 'club-1',
            startDate: '2026-03-22',
            endDate: '2026-03-23',
            location: 'Lexington, KY',
            preEntryFee: '31.50',
            dayOfShowFee: '41',
            acceptCheckPayments: true,
            acceptCashPayments: true,
            assignedJudges: [
              {
                judgeId: 'judge-1',
                judgeName: 'Fresh Judge',
                assignedDate: '2026-01-01',
                assignedClasses: ['Container', 'Interior'],
              },
            ],
            style: 'heritage',
            publishExperience: true,
            generatedPremium: makeGeneratedPremium('heritage'),
            inkSaver: false,
          })
        }
      >
        save mocked edit panel
      </button>
    );

    renderPage();

    await user.click(screen.getByRole('button', { name: /save mocked edit panel/i }));

    expect(updateShowLocallyMock).toHaveBeenCalledWith(
      'show-1',
      expect.objectContaining({ name: 'Bluegrass Classic Renamed', style: 'heritage' })
    );
    expect(runPremiumPublishOperationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        showId: 'show-1',
        mode: 'draft',
        intentKey: 'draft-intent-key',
        inkSaver: false,
        createPremium: expect.any(Function),
      })
    );
    const draftOperation = runPremiumPublishOperationMock.mock.calls[0]?.[0] as {
      createPremium: () => Promise<GeneratedPremium>;
    };
    const published = await draftOperation.createPremium();
    // The facts are the server's; the editor contributes only its copy and style.
    expect(published).toMatchObject({
      style: 'heritage',
      show: expect.objectContaining({ name: 'Server Name', address: '1 Server Rd' }),
      trials: [
        expect.objectContaining({
          eventNumber: '2026123401',
          maxTotalEntries: 40,
          judges: [
            { name: 'Fresh Judge', residence: 'Springfield, IL', classes: ['Container Novice'] },
          ],
        }),
      ],
      narratives: makeGeneratedPremium('heritage').narratives,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['shows', 'show-1', 'publish-info'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['shows', 'show-1', 'published-experience-content'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['shows', 'detail', 'show-1'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['shows', 'list'],
    });
    expect(setQueryDataSpy).toHaveBeenCalledWith(
      ['shows', 'detail', 'show-1'],
      expect.any(Function)
    );
    expect(setQueryDataSpy).toHaveBeenCalledWith(['shows', 'list'], expect.any(Function));
    // The saved show comes from the show store, which carries no trials
    // (StoreShow, MYK9-676): the cache write must MERGE it over the query's
    // row, keeping the embedded trials, not replace the row with it.
    const embeddedTrials = [{ id: 'trial-1', name: 'Trial 1', date: '2026-03-22' }];
    const detailUpdater = setQueryDataSpy.mock.calls.find(
      ([key]) => JSON.stringify(key) === JSON.stringify(['shows', 'detail', 'show-1'])
    )?.[1] as (current: unknown) => Record<string, unknown>;
    expect(detailUpdater({ id: 'show-1', style: 'monogram', trials: embeddedTrials })).toEqual(
      expect.objectContaining({ style: 'heritage', trials: embeddedTrials })
    );
  });

  it('keeps the editor open and surfaces calm recovery copy when premium publish fails', async () => {
    const user = userEvent.setup();
    mockAuthContext.isSecretary = true;
    runPremiumPublishOperationMock.mockRejectedValueOnce(
      new Error('organization is missing: internal configuration details')
    );
    showEditPanelMock.impl = ({ onSave }) => (
      <button
        onClick={() => {
          void onSave({
            name: 'Bluegrass Classic Renamed',
            status: 'draft',
            organization: null,
            clubId: 'club-1',
            startDate: '2026-03-22',
            endDate: '2026-03-23',
            publishExperience: true,
            generatedPremium: makeGeneratedPremium('heritage'),
          }).catch(error => {
            // What EditPanelWrapper reports for a rejected onSave.
            const { title, description } = friendlySaveError(error);
            notificationsErrorMock(title, { description });
          });
        }}
      >
        save mocked edit panel
      </button>
    );

    renderPage();

    await user.click(screen.getByRole('button', { name: /save mocked edit panel/i }));

    await waitFor(() => {
      expect(notificationsErrorMock).toHaveBeenCalledWith("Couldn't save your changes", {
        description:
          "Set this show's organization to AKC, UKC or ASCA in Show settings, then try again. Your changes are still here.",
      });
    });
    expect(screen.getByRole('button', { name: /save mocked edit panel/i })).toBeInTheDocument();
    expect(notificationsErrorMock.mock.calls[0]?.[1]?.description).not.toContain(
      'internal configuration'
    );
  });

  describe('a club admin, who manages this show (MYK9-630 phase 3)', () => {
    // REWRITTEN. #2180 admitted a club-scoped CLUB ADMIN to the section routes
    // (`canManageShowSurface`) but held them on the exhibitor surface with a
    // second, narrower predicate. Every finding since came out of that gap — a
    // blank `/shows/:id/setup` (#2331) and an inert "Show settings…" that left
    // `?edit=true` in their URL (MYK9-653). Richard's ruling on 2026-09-18:
    // club admins are managers and get the same six tabs as a secretary. One
    // predicate now decides the surface, the section routes, the header Actions
    // menu and the Show settings panel.
    beforeEach(() => {
      mockAuthContext.isSecretary = false;
      mockAuthContext.isAdmin = false;
      // The fixture types `hasRole` as `() => boolean`; the rest arguments keep
      // that assignable while still reading the role the caller passes.
      mockAuthContext.hasRole.mockImplementation((...args: unknown[]) => args[0] === 'club_admin');
      mockAuthContext.userWithRoles = {
        databaseUserId: 'person-1',
        scopes: [
          {
            userId: 'user-1',
            roleId: 'club_admin',
            scopeType: 'club',
            scopeId: 'club-1',
            createdAt: new Date(),
          },
        ],
      };
    });

    it('renders a management page, not a blank body, at a section URL', async () => {
      renderPage('show-1', '/entries');

      expect(await screen.findByTestId('canonical-entries-child')).toBeInTheDocument();
    });

    it("tells the header's ? it is on the manager view", () => {
      renderPage();

      expect(renderHook(() => useIsPageManagerView()).result.current).toBe(true);
    });

    it('gets the six-tab management strip, like a secretary', () => {
      renderPage();

      for (const label of [
        /^Show Desk/,
        /^Needs Attention/,
        /^Entry Forms/,
        /^Finish/,
        /^Reports/,
        /^Details/,
      ]) {
        expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
      }
    });

    it('has no Show Map tab (it went with Setup, MYK9-957)', () => {
      renderPage();

      expect(screen.queryByRole('tab', { name: /^Show Map/ })).toBeNull();
    });

    // MYK9-653, absorbed by this change. The bug was that "Show settings…" in
    // the header Actions menu appended `?edit=true` for a club admin, nothing
    // opened (only `ShowManagementShell` mounts `ShowEditPanel`), and the param
    // was never stripped, so it rode along into every later in-page navigation.
    // Now the shell IS their surface, so the same link opens the panel and the
    // shell's own effect cleans the URL.
    it('opens Show settings in place on ?edit=true and strips the param (MYK9-653)', async () => {
      showEditPanelMock.impl = ({ open }) => (open ? <div data-testid="show-edit-panel" /> : null);

      renderPage('show-1', '', '?edit=true');

      expect(await screen.findByTestId('show-edit-panel')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByTestId('page-location')).toHaveTextContent('/shows/show-1')
      );
      expect(screen.getByTestId('page-location').textContent).not.toContain('edit=true');
    });

    it('never renders the exhibitor body — and IS on the management one', () => {
      renderPage();

      // The positive control has to be on the same render, or the assertion
      // below cannot tell "management surface" from "no surface at all": under
      // the mutation that removes the club-admin arm from `canManageShowSurface`
      // this fixture has no entries, the audience resolves to 'public', no tab
      // strip is built, and a bare absence check stays green while the rule it
      // guards is broken (REV-2341 lens P, P6).
      expect(screen.getByRole('tab', { name: /^Finish/ })).toBeInTheDocument();

      expect(screen.queryByRole('tab', { name: /^My Entries/ })).toBeNull();
      expect(screen.queryByRole('tab', { name: /^Trials/ })).toBeNull();
    });
  });

  describe('a club admin of ANOTHER club — the positive control', () => {
    // The gate is club-scoped. Widening the surface must not widen the role:
    // scoping this fixture to `club-2` while the show belongs to `club-1` is
    // the only difference from the block above.
    beforeEach(() => {
      mockAuthContext.isSecretary = false;
      mockAuthContext.isAdmin = false;
      mockAuthContext.hasRole.mockImplementation((...args: unknown[]) => args[0] === 'club_admin');
      mockAuthContext.userWithRoles = {
        databaseUserId: 'person-1',
        scopes: [
          {
            userId: 'user-1',
            roleId: 'club_admin',
            scopeType: 'club',
            scopeId: 'club-2',
            createdAt: new Date(),
          },
        ],
      };
    });

    it("keeps the header's ? on the exhibitor view", () => {
      renderPage();

      expect(renderHook(() => useIsPageManagerView()).result.current).toBe(false);
    });

    it('gets no management tabs', () => {
      renderPage();

      expect(screen.queryByRole('tab', { name: /^Show Day/ })).toBeNull();
      expect(screen.queryByRole('tab', { name: /^Setup/ })).toBeNull();
      expect(screen.queryByRole('tab', { name: /^Reports/ })).toBeNull();
    });
  });

  describe('manager deep links into the tabs (MYK9-634, MYK9-630 AC3)', () => {
    beforeEach(() => {
      mockAuthContext.isSecretary = true;
    });

    // PIN, not a fix: this one also passes before the change, because the
    // `pending` audience already held the page while RBAC was cold. It is here
    // so the property cannot be lost, NOT as evidence of the reported crash.
    it('never mounts the exhibitor entries body for a manager whose roles are still cold', () => {
      // A cold load: RBAC loading AND no roles yet. That is the only state in
      // which nothing is known about the viewer.
      mockAuthContext.rbacLoading = true;
      mockAuthContext.userWithRoles = null;

      renderPage('show-1', '', '?tab=my-entries');

      expect(screen.queryByTestId('my-entries-tab')).toBeNull();
      expect(screen.queryByText("We couldn't open this page")).toBeNull();
    });

    // The tab strip is not built at all while roles are cold -- the audience is
    // `pending` and the page early-returns a skeleton. Round 1 added a second
    // filter on `allowedTabs` for this; round 2 proved it unreachable (mutating
    // it open red nothing) and deleted it. This case pins the PROPERTY, and
    // says plainly which gate delivers it rather than claiming a mutation that
    // no longer reds.
    it('builds no tab strip at all while roles are cold', () => {
      mockAuthContext.isSecretary = false;
      mockAuthContext.rbacLoading = true;
      mockAuthContext.userWithRoles = null;
      seedOwnedEntry();

      renderPage('show-1', '', '?tab=my-entries');

      expect(screen.queryAllByRole('tab')).toHaveLength(0);
      expect(screen.queryByTestId('my-entries-tab')).toBeNull();
    });

    // Mutation-proven: `viewerRolesUnresolved` -> `rbacLoading` reds this.
    it('keeps the exhibitor entries tab through a WARM rbac refresh', () => {
      // `useRbacLifecycle` re-runs `load()` on a 5-minute interval and on every
      // `online` event, and `load()` sets `isLoading: true` while PRESERVING the
      // roles it already has. Treating that as "not resolved" made an
      // exhibitor's My Entries tab vanish and the body flip back to Overview
      // every five minutes, mid-session, for as long as the round trip took.
      mockAuthContext.isSecretary = false;
      mockAuthContext.rbacLoading = true; // refreshing...
      // ...but the roles from the last load are still here.
      seedOwnedEntry();

      renderPage('show-1', '', '?tab=my-entries');

      expect(screen.getByRole('tab', { name: /^My Entries/ })).toBeInTheDocument();
      expect(screen.getByTestId('my-entries-tab')).toBeInTheDocument();
    });

    it('carries a bookmark hash through the ?tab= hop, as the path redirect does', async () => {
      renderPage('show-1', '', '?tab=my-entries#focus-entry-7');

      expect(await screen.findByTestId('canonical-entries-child')).toBeInTheDocument();
      expect(screen.getByTestId('page-location')).toHaveTextContent(
        '/shows/show-1/entries#focus-entry-7'
      );
    });

    it('sends a resolved manager from ?tab=my-entries to the Entries page', async () => {
      renderPage('show-1', '', '?tab=my-entries');

      expect(await screen.findByTestId('canonical-entries-child')).toBeInTheDocument();
      expect(screen.queryByTestId('my-entries-tab')).toBeNull();
    });

    // MYK9-957: Setup is the show home now; classes open Select classes.
    it.each([
      ['?tab=trials', '/shows/show-1'],
      ['?tab=classes', '/shows/show-1?select=classes'],
      ['?tab=map', '/shows/show-1'],
    ])('sends a manager from %s to %s', async (query, landing) => {
      renderPage('show-1', '', query);

      await waitFor(() => expect(screen.getByTestId('page-location').textContent).toBe(landing));
    });

    it("leaves an exhibitor's own ?tab=my-entries alone", async () => {
      mockAuthContext.isSecretary = false;
      seedOwnedEntry();

      renderPage('show-1', '', '?tab=my-entries');

      expect(await screen.findByTestId('my-entries-tab')).toBeInTheDocument();
      expect(screen.queryByTestId('canonical-entries-child')).toBeNull();
    });

    it('gives Entry Forms no count and makes no second entries query (AC3, MYK9-3247)', () => {
      mockShowEntries = [
        { id: 'e1', show_id: 'show-1', class_id: 'class-a' },
        { id: 'e2', show_id: 'show-1', class_id: 'class-a' },
        { id: 'e3', show_id: 'show-1', class_id: 'class-b' },
      ];

      renderPage();

      expect(screen.getByRole('tab', { name: /^Entry Forms/ }).textContent).toBe('Entry Forms');
      // The stub tab's private `getEntriesByShow` read is deleted, so no count can
      // disagree with the body (517 beside "No Entries Yet").
      expect(getEntriesByShowMock).not.toHaveBeenCalled();
    });
  });

  // MYK9-986: the class rows the page builds for the exhibitor's schedule, on the demo show's
  // shape (scent_work trial, no start_time, one submitted and two withdrawn entries).
  describe('Schedule class rows (MYK9-986, MYK9-3463)', () => {
    it('shows the revised start, expected entries only, "Novice A" and the posted ring', async () => {
      mockAuthContext.isSecretary = false;
      mockTrials = [
        {
          id: 'trial-1',
          showId: 'show-1',
          trialDate: '2026-10-10',
          trialNumber: '1',
          name: 'Saturday',
          trialType: 'scent_work',
          timezone: 'America/Chicago',
        },
      ];
      mockTrialClasses = {
        'trial-1': [
          {
            id: 'class-ext',
            element: 'Exterior',
            level: 'Novice',
            section: 'A',
            startTime: '',
            revisedExpectedStart: '2026-10-10T12:30:00.000Z',
            status: 'Scheduled',
            ring: 'Gym',
          },
        ],
      };
      mockDogs = [{ id: 'dog-1', ownerId: 'person-1' }];
      mockShowEntries = [
        // Owned by the viewer, so the page opens the exhibitor tabs rather than the landing.
        {
          id: 'e1',
          show_id: 'show-1',
          class_id: 'class-ext',
          entry_status: 'submitted',
          dog_id: 'dog-1',
        },
        { id: 'e2', show_id: 'show-1', class_id: 'class-ext', entry_status: 'withdrawn' },
        { id: 'e3', show_id: 'show-1', class_id: 'class-ext', entry_status: 'withdrawn' },
      ];

      window.HTMLElement.prototype.scrollIntoView = vi.fn();
      renderPage('show-1', '', '?tab=schedule#classes');

      const row = await screen.findByRole('link', { name: /Novice A/ });
      expect(row).toHaveTextContent('7:30 AM');
      // Expected entries only: the two withdrawn entries are not counted.
      expect(row).toHaveTextContent('1 entry');
      expect(row).toHaveTextContent('My entry');
      expect(screen.getByText('Gym', { exact: false })).toBeInTheDocument();
    });
  });
});
