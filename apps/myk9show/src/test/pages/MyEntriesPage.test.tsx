import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MyEntriesPage from '@/pages/MyEntriesPage';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import { useAuthContext } from '@/hooks/useAuthContext';
import { getUserEntries } from '@/services/database/entries';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import {
  UNCONFIRMED_EMPTY_HEADLINE,
  UNCONFIRMED_EMPTY_DETAIL,
} from '@/pages/MyEntriesPage/modules/UnconfirmedReadNotice';
import { ENTRIES_LOAD_ERROR } from '@/pages/MyEntriesPage/modules/myShowsCopy';
import { UserRole, type UserWithRoles } from '@/types/auth-types';
import { fromAny } from '@total-typescript/shoehorn';
import { mockSupabase, createChainableQuery } from '@/test/mocks/supabase';
import { expectedLocalDate } from '@/test/utils/expectedLocalDate';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import {
  chooseClassOption,
  optionsButtonName,
} from '@/pages/MyEntriesPage/modules/classDoor.testHelpers';

// Mock dependencies
const mockCheckInMutateAsync = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockUseCheckInMutation = vi.hoisted(() =>
  vi.fn((_options?: unknown) => ({
    mutateAsync: mockCheckInMutateAsync,
  }))
);

vi.mock('@/hooks/useAuthContext');
vi.mock('@/hooks/useBreadcrumb', () => ({
  useBreadcrumb: () => [{ label: 'Home', href: '/' }, { label: 'My Shows' }],
}));
vi.mock('@/services/NotificationService', () => ({
  useStatusUpdates: () => ({ status: null }),
}));
vi.mock('@/services/AuditService', () => ({
  auditService: {
    log: vi.fn(),
  },
  AuditAction: {
    READ: 'READ',
    UPDATE: 'UPDATE',
  },
}));
vi.mock('@/services/LoggingService', () => ({
  LoggingService: {
    getInstance: () => ({
      error: vi.fn(),
      log: vi.fn(),
      info: vi.fn(),
    }),
  },
  // useMyEntriesData's catch block calls the `logger` named export; without it
  // the mock throws inside the error path and masks whatever is being tested.
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));
// The page saves entered shows for offline use in the background; that download is the at-show
// adapter's, tested there. Left real, it can settle after this file's DOM is torn down.
vi.mock('@/features/account-entry-read/saveEnteredShowsOffline', () => ({
  saveEnteredShowsOffline: vi.fn(),
}));
vi.mock('@/services/database/entries', () => ({
  getUserEntries: vi.fn().mockResolvedValue({ data: [], error: null, source: 'confirmed' }),
}));
vi.mock('@/hooks/mutations/useCheckInMutation', () => ({
  useCheckInMutation: (options?: unknown) => mockUseCheckInMutation(options),
}));
const mockUseDogsByOwnerQuery = vi.hoisted(() =>
  vi.fn((_ownerId?: string, _enabled?: boolean) => ({ data: [] as unknown[], isLoading: false }))
);
vi.mock('@/hooks/queries/useDogsDatabase', () => ({
  useDogsByOwnerQuery: (ownerId?: string, enabled?: boolean) =>
    mockUseDogsByOwnerQuery(ownerId, enabled),
}));
vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntryStatisticsQuery: () => ({ data: null }),
  useEntriesQuery: () => ({ data: [] }),
}));
vi.mock('@/hooks/queries/useSelfCheckinEnabled', () => ({
  useSelfCheckinMap: (classIds: string[]) =>
    Object.fromEntries(classIds.map(classId => [classId, true])),
}));
const mockUseCurrentUserPersonId = vi.hoisted(() => vi.fn((): string | null => null));
vi.mock('@/hooks/useRoleBasedData', async () => {
  // MIRRORS THE REAL HOOK, and must keep doing so. `useCurrentUserPersonId`
  // returns `userWithRoles.databaseUserId` FIRST and consults the people-store
  // lookup only when it is falsy (`useRoleBasedData.ts:187`). This file used to
  // stub it as the people lookup alone, returning null while the auth mock
  // carried a `databaseUserId` — a world the real hook cannot produce. The page
  // survived it only because `useMyEntriesData` re-applied the same fallback
  // itself, so these cases were really testing the duplicate, not the resolver.
  // MYK9-629 removed the duplicate; the mock had to stop lying rather than the
  // dead fallback be preserved. `mockUseCurrentUserPersonId` still drives the
  // legacy half, which is what every caller of it sets.
  const { useAuthContext } = await import('@/hooks/useAuthContext');
  return {
    useCurrentUserPersonId: () => {
      const auth = (
        useAuthContext as unknown as () => { userWithRoles?: { databaseUserId?: string } }
      )();
      return auth?.userWithRoles?.databaseUserId ?? mockUseCurrentUserPersonId();
    },
  };
});
vi.mock('@/components/panels/edit', () => ({
  AddDogPanel: () => <div data-testid="add-dog-panel" />,
}));

// The waitlist section reads `waitlist_entries` — a table the entries axis
// knows nothing about. Both hooks default to "no positions" so every existing
// test in this file is unchanged; the MYK9-417 block below seeds a real one.
const mockUseMyWaitlistEntries = vi.hoisted(() =>
  vi.fn(() => ({
    entries: [] as unknown[],
    activePositionCount: 0,
    isLoading: false,
    error: null,
    withdraw: { mutate: vi.fn(), isPending: false },
    startPayment: {
      mutate: vi.fn(),
      isPending: false,
      isError: false,
      error: null,
      variables: undefined,
    },
    decline: {
      mutate: vi.fn(),
      isPending: false,
      isError: false,
      error: null,
      variables: undefined,
    },
    refetchWaitlistOffers: vi.fn(),
  }))
);
/** The hoisted mock's own default, reusable by any describe that needs it back. */
const WAITLIST_NONE = mockUseMyWaitlistEntries();
vi.mock('@/hooks/queries/useMyWaitlistEntries', () => ({
  useMyWaitlistEntries: () => mockUseMyWaitlistEntries(),
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: { id: 'exhibitor-1' }, isLoading: false }),
}));
// MYK9-3075: the draw-request state is driven per test; the default is "none, nothing running".
const drawState = vi.hoisted(() => ({
  value: {
    exhibitorId: 'exhibitor-1' as string | undefined,
    lines: [] as unknown[],
    unavailable: false,
    mayHaveRequests: false,
    retry: () => {},
  },
}));
vi.mock('@/pages/MyEntriesPage/modules/useDrawRequests', async importOriginal => ({
  ...(await importOriginal<typeof import('@/pages/MyEntriesPage/modules/useDrawRequests')>()),
  useDrawRequests: () => drawState.value,
}));

// Mock entry data
const mockEntries = [
  {
    id: 'entry-1',
    registrationId: 'reg-1',
    showId: 'show-1',
    showName: 'Spring Agility Trial',
    showDate: new Date(Date.now() + 86400000), // Tomorrow
    location: { venue: 'Test Venue', city: 'Test City', state: 'CA' },
    dogName: 'Max',
    dogId: 'dog-1',
    classes: [{ id: 'class-1', name: 'Novice A', number: '101', fee: 25, status: 'entered' }],
    totalFee: 25,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    confirmationNumber: 'ABC123',
    submittedAt: new Date(Date.now() - 604800000), // 1 week ago
    lastUpdated: new Date(Date.now() - 86400000), // Yesterday
  },
  {
    id: 'entry-2',
    registrationId: 'reg-2',
    showId: 'show-2',
    showName: 'Summer Obedience Trial',
    showDate: new Date(Date.now() + 604800000), // 1 week from now
    location: { venue: 'Test Venue 2', city: 'Test City 2', state: 'NY' },
    dogName: 'Bella',
    dogId: 'dog-2',
    classes: [{ id: 'class-2', name: 'Open A', number: '201', fee: 30, status: 'entered' }],
    totalFee: 30,
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    confirmationNumber: 'DEF456',
    submittedAt: new Date(Date.now() - 172800000), // 2 days ago
    lastUpdated: new Date(Date.now() - 86400000), // Yesterday
  },
];

const mockUser = fromAny<UserWithRoles, unknown>({
  id: 'user-1',
  email: 'test@example.com',
  user_metadata: { first_name: 'Test', last_name: 'User' },
  roles: [UserRole.EXHIBITOR],
  permissions: [],
});

const settledSyncStatus: ReplicationSyncContextValue['status'] = {
  isSyncing: false,
  lastSyncAt: new Date('2026-06-01T12:00:00Z'),
  error: null,
  tablesStatus: {
    entries: 'success',
    dogs: 'success',
    classes: 'success',
    shows: 'success',
  },
};

const renderWithProviders = (
  ui: React.ReactElement,
  initialRoute = '/my-entries',
  syncStatus: ReplicationSyncContextValue['status'] = settledSyncStatus
) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ReplicationSyncTestProvider
        value={{ status: syncStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
      >
        <MemoryRouter initialEntries={[initialRoute]}>{ui}</MemoryRouter>
      </ReplicationSyncTestProvider>
    </QueryClientProvider>
  );
};

function makeResultRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'entry-1',
    registration_id: 'reg-1',
    show_id: 'show-1',
    dog_id: 'dog-1',
    class_id: 'class-1',
    trial_id: 'trial-1',
    handler_id: 'person-1',
    entry_status: 'accepted',
    payment_status: 'paid_online',
    entry_fee: 25,
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    search_time_seconds: 42.18,
    total_faults: 0,
    final_placement: 1,
    class_results_released_at: '2026-09-14T20:00:00.000Z',
    dog_image_url: '/placeholder-dog.png',
    submitted_at: '2026-06-01T12:00:00.000Z',
    created_at: '2026-06-01T12:00:00.000Z',
    updated_at: '2026-06-01T12:00:00.000Z',
    dog: { id: 'dog-1', name: 'Ditto', call_name: 'Ditto' },
    show: {
      id: 'show-1',
      name: 'Rocky Mountain Classic',
      start_date: '2026-09-14',
      end_date: '2026-09-14',
      entry_close_date: '2026-09-01',
      venue_name: 'Fairgrounds',
      city: 'Denver',
      state: 'CO',
    },
    class: { id: 'class-1', name: 'Container Novice A', class_number: '101' },
    trial: { id: 'trial-1', trial_type: 'Scent Work' },
    registration: { id: 'reg-1', confirmation_number: 'ABC123', payment_status: 'paid_online' },
    ...overrides,
  };
}

// Authenticate with a resolved person id so getUserEntries actually runs.
const seedAuthWithPerson = () =>
  (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
    user: mockUser,
    userWithRoles: { ...mockUser, databaseUserId: 'person-1' },
    personId: 'person-1',
    personIdentityState: 'resolved',
    hasUsablePersonId: true,
    isAuthenticated: true,
  });

/** One unscored result row per show (`show-1`..`show-N`), distinct ids so each is its own show. */
const makeShowRows = (showCount: number, overrides: Record<string, unknown> = {}) =>
  Array.from({ length: showCount }, (_, i) => {
    const n = i + 1;
    return makeResultRow({
      id: `entry-${n}`,
      registration_id: `reg-${n}`,
      show_id: `show-${n}`,
      class_id: `class-${n}`,
      show: {
        id: `show-${n}`,
        name: `Show ${n}`,
        start_date: '2026-09-14',
        end_date: '2026-09-14',
        entry_close_date: '2026-09-01',
        venue_name: 'Fairgrounds',
        city: 'Denver',
        state: 'CO',
      },
      class: { id: `class-${n}`, name: 'Container Novice A', class_number: '101' },
      registration: { id: `reg-${n}`, confirmation_number: `ABC12${n}` },
      is_scored: false,
      result_status: null,
      final_placement: null,
      class_results_released_at: null,
      ...overrides,
    });
  });

// Seed loaded entries so the page renders its full stat/tab layout instead of
// the no-entry FirstRunZeroState. Rows are unscored/unreleased to avoid the
// result-reveal dialog firing during structural assertions. Defaults to three
// shows: the filter rail only appears from the third (MYK9-1286).
const seedLoadedEntry = (showCount = 3) => {
  seedAuthWithPerson();
  (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
    source: 'confirmed',
    data: makeShowRows(showCount),
    error: null,
  });
};

/**
 * One accepted, unscored entry — the shape the exhibitor self check-in flow
 * needs. Shared by the success and failure paths so the two tests cannot drift
 * apart on fixture details that have nothing to do with what they assert.
 *
 * The row sits AT THE GATE rather than at `'no-status'`: on the dog-first list
 * a class that already carries a check-in state is the one that offers the
 * "change" link into `CheckInStatusDialog`, and the dialog is what these two
 * tests are about (which mutation it calls, and that a rejection keeps it
 * open). The untouched `'no-status'` path writes through the dog card's day
 * button instead and is pinned in `useMyEntriesDialogs.checkIn.test.ts`.
 */
const buildSelfCheckinEntryRow = () => ({
  id: 'entry-1',
  registration_id: 'reg-1',
  show_id: 'show-1',
  dog_id: 'dog-1',
  class_id: 'class-1',
  trial_id: 'trial-1',
  handler_id: 'person-1',
  entry_status: 'accepted',
  payment_status: 'paid_online',
  entry_fee: 25,
  check_in_status: 'at-gate',
  is_scored: false,
  result_status: null,
  search_time_seconds: null,
  total_faults: null,
  final_placement: null,
  submitted_at: '2026-06-01T12:00:00.000Z',
  created_at: '2026-06-01T12:00:00.000Z',
  updated_at: '2026-06-01T12:00:00.000Z',
  dog: { id: 'dog-1', name: 'Koda', call_name: 'Koda' },
  show: {
    id: 'show-1',
    name: 'Spring Trial',
    start_date: '2026-06-15',
    end_date: '2026-06-16',
    entry_close_date: '2026-06-01',
    venue: 'Test Venue',
    city: 'Portland',
    state: 'OR',
  },
  class: { id: 'class-1', name: 'Novice A', class_number: '101' },
  trial: { id: 'trial-1', trial_type: 'Scent Work' },
  registration: { id: 'reg-1', confirmation_number: 'ABC123' },
});

/** Walks the class row's Options menu down to a submitted check-in status change. */
const submitSelfCheckin = async (user: ReturnType<typeof userEvent.setup>) => {
  await screen.findByText('Spring Trial');
  // The class row's Options menu holds the check-in change.
  await chooseClassOption(
    user,
    await screen.findByRole('button', { name: optionsButtonName('', 'Novice A') }),
    /^Change check-in for .*, Novice A$/
  );
  const statusOptions = await screen.findAllByRole('radio', { name: /checked in/i });
  const checkedInOption = statusOptions.find(
    option => option.getAttribute('aria-labelledby') === 'checked-in-label'
  );
  expect(checkedInOption).toBeDefined();
  await user.click(checkedInOption as HTMLElement);
  await user.click(screen.getByRole('button', { name: /update status/i }));
};

describe('MyEntriesPage UI Improvements', () => {
  beforeEach(() => {
    mockViewportWidth(500);
    vi.clearAllMocks();
    localStorage.clear();
    // clearAllMocks resets call history but not return-value overrides, so restore
    // the defaults (no dogs, no entries) for every test explicitly — otherwise a
    // prior seedLoadedEntry() leaks its resolved entry into later zero-state tests.
    mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: false });
    mockUseCurrentUserPersonId.mockReturnValue(null);
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });
    (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      userWithRoles: null,
      personId: null,
      personIdentityState: 'unresolved',
      hasUsablePersonId: false,
      isAuthenticated: true,
    });
  });

  it('names the exhibitor hub My Shows', async () => {
    renderWithProviders(<MyEntriesPage />);

    expect(await screen.findByRole('heading', { name: 'My Shows' })).toBeInTheDocument();
  });

  describe('Fake Trend Data Removal', () => {
    it('should NOT display hardcoded trend percentages', async () => {
      seedLoadedEntry();
      renderWithProviders(<MyEntriesPage />);

      // Wait for the full layout (tabs only render once entries exist)
      await screen.findByRole('radiogroup', { name: /filter by entry status/i });

      // Verify no fake trend percentages exist
      expect(screen.queryByText('+5%')).not.toBeInTheDocument();
      expect(screen.queryByText('+12%')).not.toBeInTheDocument();
      expect(screen.queryByText('-3%')).not.toBeInTheDocument();
      expect(screen.queryByText('+8%')).not.toBeInTheDocument();
    });

    it('should render the stats area without fake data', async () => {
      seedLoadedEntry();
      renderWithProviders(<MyEntriesPage />);

      await screen.findByRole('radiogroup', { name: /filter by entry status/i });

      // Verify the page renders its filters and no fake trend strings leak in
      // from anywhere on the page.
      expect(
        screen.getByRole('radiogroup', { name: /filter by entry status/i })
      ).toBeInTheDocument();
      expect(screen.queryByText('+5%')).not.toBeInTheDocument();
      expect(screen.queryByText('+12%')).not.toBeInTheDocument();
    });
  });

  describe('Find a show button', () => {
    it('should display "Find a show" button in header, with no greeting', async () => {
      // The header CTA is present in every state, including the zero-state.
      renderWithProviders(<MyEntriesPage />);

      const findShowButton = await screen.findByRole('button', { name: /^find a show$/i });
      expect(findShowButton).toBeInTheDocument();
    });
  });

  describe('Tab Structure', () => {
    it('keeps the tab strip on the time axis alone', async () => {
      seedLoadedEntry();
      // The When row shows only for an old `?tab=` link (MYK9-3294).
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

      await screen.findByRole('radiogroup', { name: /filter by time/i });

      // One axis, and a real partition: every entry is in exactly one of
      // Upcoming or Completed, and they sum to All. Status used to sit here as
      // three more sibling tabs, which double-counted every entry and made
      // "accepted AND still ahead of me" unexpressable — see Phase A of
      // docs/plan-ia-exhibitor-surface.md.
      //
      // The axis is now a radiogroup rather than a tablist: it narrows the same
      // list of the same cards, so it is a filter, and tab semantics would
      // promise assistive tech a different VIEW. The partition it expresses is
      // unchanged and still pinned in useMyEntriesFilters.test.ts.
      const timeAxis = screen.getByRole('radiogroup', { name: /filter by time/i });
      for (const label of [/All/i, /Upcoming/i, /Completed/i]) {
        expect(within(timeAxis).getByRole('radio', { name: label })).toBeInTheDocument();
      }
      expect(within(timeAxis).getAllByRole('radio')).toHaveLength(3);
      // Nothing on this page claims tab semantics any more.
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    });

    it('keeps the filter chip focused when a filter leaves no results', async () => {
      mockViewportWidth(1440);
      const user = userEvent.setup();
      seedLoadedEntry();
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries');

      const statusAxis = await screen.findByRole('radiogroup', { name: /filter by entry status/i });
      const waitlist = within(statusAxis).getByRole('radio', { name: /Waitlist/i });
      // Keyboard, as a keyboard user would.
      waitlist.focus();
      await user.keyboard('{Enter}');

      // The same chip, still in the document and still focused.
      expect(waitlist).toBeInTheDocument();
      expect(document.activeElement).toBe(waitlist);
    });

    it('offers entry status as a composable second axis, not more tabs', async () => {
      seedLoadedEntry();
      // The When row shows only for an old `?tab=` link (MYK9-3294).
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

      await screen.findByRole('radiogroup', { name: /filter by time/i });

      // radiogroup, not tablist: these chips NARROW whichever tab is active.
      // Tab semantics would tell assistive tech the selection is replaced.
      const statusAxis = screen.getByRole('radiogroup', { name: /filter by entry status/i });
      for (const label of [/Any status/i, /Pending/i, /Accepted/i, /Waitlist/i]) {
        expect(within(statusAxis).getByRole('radio', { name: label })).toBeInTheDocument();
      }

      // The retired ids must not come back on the time axis.
      const timeAxis = screen.getByRole('radiogroup', { name: /filter by time/i });
      for (const label of [/Pending/i, /Accepted/i, /Waitlist/i]) {
        expect(within(timeAxis).queryByRole('radio', { name: label })).not.toBeInTheDocument();
      }
    });

    it('wraps the filters on narrow screens instead of scrolling them sideways', async () => {
      seedLoadedEntry();
      // The When row shows only for an old `?tab=` link (MYK9-3294).
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

      // The tab strip used to scroll horizontally on phones, which hides
      // options with no indication they exist. Chips wrap instead.
      for (const name of [/filter by time/i, /filter by entry status/i]) {
        const axis = await screen.findByRole('radiogroup', { name });
        expect(axis).toHaveClass('flex-wrap');
        expect(axis).not.toHaveClass('overflow-x-auto');
      }
    });
  });

  describe('Filter rail threshold (MYK9-1286)', () => {
    const timeRail = () => screen.queryByRole('radiogroup', { name: /filter by time/i });

    it.each([500, 1440])('hides the rail for two shows at %ipx', async width => {
      mockViewportWidth(width);
      seedLoadedEntry(2);
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries');

      await screen.findAllByText('Show 1');
      expect(timeRail()).toBeNull();
    });

    it('keeps the rail for two shows when a deep link narrows the list', async () => {
      seedLoadedEntry(2);
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

      expect(await screen.findByRole('radiogroup', { name: /filter by time/i })).toBeVisible();
    });

    it('shows the rail from the third show, without the When row (MYK9-3294)', async () => {
      seedLoadedEntry(3);
      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries');

      expect(
        await screen.findByRole('radiogroup', { name: /filter by entry status/i })
      ).toBeVisible();
      expect(timeRail()).toBeNull();
    });

    it.each([500, 1440])(
      'keeps the rail and the focused All chip after the deep-linked narrowing is undone at %ipx',
      async width => {
        const user = userEvent.setup();
        mockViewportWidth(width);
        seedLoadedEntry(2);
        renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

        const rail = await screen.findByRole('radiogroup', { name: /filter by time/i });
        const all = within(rail).getByRole('radio', { name: /^All/i });
        all.focus();
        await user.keyboard('{Enter}');

        expect(all).toBeInTheDocument();
        expect(document.activeElement).toBe(all);
        expect(timeRail()).not.toBeNull();
      }
    );
  });

  describe('Mobile information density', () => {
    it('puts the entries section first on phones via flex order', async () => {
      seedLoadedEntry();
      renderWithProviders(<MyEntriesPage />);

      await screen.findByRole('radiogroup', { name: /filter by entry status/i });

      // The "Class entries" label anchors the entries section wrapper.
      const entriesWrapper = screen.getByText('Class entries').closest('div');
      expect(entriesWrapper).not.toBeNull();
      expect(entriesWrapper).toHaveClass('max-[720px]:order-1');
      expect(entriesWrapper!.parentElement!).toHaveClass('flex', 'flex-col', 'gap-8');
    });
  });

  // MYK9-629 round 2. An unconfirmed read that returns ZERO rows is a SUCCESS —
  // `isError` false, `error` null — so the page must not borrow the load-error
  // card. That card promises "Your saved information is still here", which over
  // an empty list is false, and its own docblock says the `inline` variant exists
  // so that promise stays literally true when there IS something on screen.
  describe('an EMPTY read the server never confirmed', () => {
    beforeEach(() => {
      seedAuthWithPerson();
      // The file's own `beforeEach` restores every other default but not this
      // one, and a later describe sets held waitlist positions on it. Under
      // `--sequence.shuffle` that describe can run FIRST, and a held position
      // sends this page down a different branch entirely — so restore the
      // no-positions default here rather than depend on declaration order.
      mockUseMyWaitlistEntries.mockReturnValue(WAITLIST_NONE);
      // `mockReset`, not just `mockResolvedValue`: several tests in this file
      // queue `mockResolvedValueOnce` values, and `vi.clearAllMocks()` clears
      // call history WITHOUT draining that queue. Under `--sequence.shuffle` a
      // leftover error result then answers THIS test's first read, and the page
      // renders its load-error branch long before reaching the empty one.
      (getUserEntries as ReturnType<typeof vi.fn>).mockReset();
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: [],
        error: null,
        source: 'replica-offline',
      });
    });

    it('says we could not confirm, claims nothing about saved data, and offers Retry', async () => {
      renderWithProviders(<MyEntriesPage />);

      expect(await screen.findByText(UNCONFIRMED_EMPTY_HEADLINE)).toBeInTheDocument();
      expect(screen.getByText(UNCONFIRMED_EMPTY_DETAIL)).toBeInTheDocument();
      // The false promise, in the exact words the card would have used.
      expect(screen.queryByText(/saved information is still here/i)).not.toBeInTheDocument();
      expect(screen.queryByText(ENTRIES_LOAD_ERROR)).not.toBeInTheDocument();
      // ...and not the first-run claim either: "you have never entered a show" is
      // a statement about this exhibitor's whole standing, from a read that never
      // reached the server.
      expect(screen.queryByText(/add your first dog/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/let's get you set up/i)).not.toBeInTheDocument();
      // The exhibitor still gets the action.
      expect(screen.getByRole('button', { name: /try again/i })).toBeEnabled();
    });

    it('DOES make the first-run claim once the same empty read is confirmed', async () => {
      // The positive control: without it the assertions above would pass on a
      // page that simply rendered nothing.
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: [],
        error: null,
        source: 'confirmed',
      });

      renderWithProviders(<MyEntriesPage />);

      expect(await screen.findByText(/Welcome!/i)).toBeInTheDocument();
      expect(screen.queryByText(UNCONFIRMED_EMPTY_HEADLINE)).not.toBeInTheDocument();
    });
  });

  describe('Zero State (no entries)', () => {
    it('renders FirstRunZeroState instead of the stat/tab stack', async () => {
      // A RESOLVED identity is what makes "you have no entries" a claim the
      // page may make. Without it this test passed against the old bug, where
      // an unresolved person id also produced the welcome screen.
      seedAuthWithPerson();
      renderWithProviders(<MyEntriesPage />);

      // The welcoming zero-state replaces the whole stat/dog/tab stack.
      expect(await screen.findByText(/Welcome!/i)).toBeInTheDocument();
      // No filters and no zeroed stat noise for a brand-new exhibitor.
      expect(screen.queryByRole('radiogroup', { name: /filter by time/i })).not.toBeInTheDocument();
    });

    it('shows a syncing skeleton instead of the first-run welcome while entries are still syncing', async () => {
      const { container } = renderWithProviders(<MyEntriesPage />, '/my-entries', {
        ...settledSyncStatus,
        isSyncing: true,
        tablesStatus: {
          entries: 'syncing',
          dogs: 'success',
          classes: 'success',
          shows: 'success',
        },
      });

      await waitFor(() => expect(container.querySelector('.animate-pulse')).toBeInTheDocument());
      expect(screen.queryByText(/Welcome!/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add your first dog/i })).not.toBeInTheDocument();
    });

    it('offers a Browse Shows link pointing at /shows', async () => {
      seedAuthWithPerson();
      renderWithProviders(<MyEntriesPage />);

      const browse = await screen.findByRole('link', { name: /browse shows/i });
      expect(browse).toHaveAttribute('href', '/shows');
    });

    it('leads with "Add Your First Dog" when the exhibitor has no dogs', async () => {
      // Identity resolved, dog query settled empty → dogs are definitively
      // none, so the first-dog CTA is shown (no loading flash).
      seedAuthWithPerson();
      mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: false });
      renderWithProviders(<MyEntriesPage />);

      expect(
        await screen.findByRole('button', { name: /add your first dog/i })
      ).toBeInTheDocument();
    });

    it('leads with browsing shows (no first-dog CTA) when the exhibitor already has dogs', async () => {
      seedAuthWithPerson();
      mockUseDogsByOwnerQuery.mockReturnValue({
        data: [{ id: 'dog-1', name: 'Koda' }],
        isLoading: false,
      });
      // No entries seeded (default getUserEntries → []), so still zero-state.
      renderWithProviders(<MyEntriesPage />);

      expect(
        await screen.findByRole('heading', { name: /let.s find a show/i })
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add your first dog/i })).not.toBeInTheDocument();
    });

    it('stays dog-neutral while dog ownership is still resolving', async () => {
      seedAuthWithPerson();
      // Dogs query in flight: ownership unknown → must not flash a dog CTA or the
      // brand-new "Welcome" copy at an exhibitor who may already own dogs.
      mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: true });
      renderWithProviders(<MyEntriesPage />);

      expect(await screen.findByRole('link', { name: /browse shows/i })).toBeInTheDocument();
      expect(screen.queryByText(/Welcome!/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add your first dog/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add another dog/i })).not.toBeInTheDocument();
    });

    it('enables the dog query from the durable person id when role data is absent', async () => {
      // My Shows uses the same durable AuthContext identity as its entry read;
      // legacy role data must not be a second source of account ownership.
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-durable-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      mockUseDogsByOwnerQuery.mockReturnValue({
        data: [{ id: 'dog-1', name: 'Koda' }],
        isLoading: false,
      });
      renderWithProviders(<MyEntriesPage />);

      // hasDogs resolves true → leads with browsing, no first-dog CTA.
      expect(
        await screen.findByRole('heading', { name: /let.s find a show/i })
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add your first dog/i })).not.toBeInTheDocument();
      // The query was enabled with the durable id (second arg = enabled flag).
      expect(mockUseDogsByOwnerQuery).toHaveBeenCalledWith('person-durable-1', true);
    });
  });

  describe('Entry Loading', () => {
    it('keeps cached rows visible while the profile refresh is unresolved', async () => {
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: { ...mockUser, databaseUserId: 'person-cached' },
        personId: 'person-cached',
        personIdentityState: 'unresolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [
          makeResultRow({
            id: 'entry-cached-1',
            registration_id: 'reg-cached-1',
            show_id: 'show-cached-1',
            dog: { id: 'dog-cached-1', name: 'Koda', call_name: 'Koda' },
            show: { ...makeResultRow().show, id: 'show-cached-1', name: 'Cached Spring Trial' },
          }),
          makeResultRow({
            id: 'entry-cached-2',
            registration_id: 'reg-cached-2',
            show_id: 'show-cached-2',
            dog: { id: 'dog-cached-2', name: 'Milo', call_name: 'Milo' },
            show: { ...makeResultRow().show, id: 'show-cached-2', name: 'Cached Summer Trial' },
          }),
        ],
        error: null,
      });

      renderWithProviders(<MyEntriesPage />);

      expect(await screen.findByText('Cached Spring Trial')).toBeInTheDocument();
      expect(screen.getByText('Cached Summer Trial')).toBeInTheDocument();
      expect(screen.queryByText(/Getting your shows ready/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Welcome!/i)).not.toBeInTheDocument();
    });

    it('does not load entries when no person id source is available', async () => {
      renderWithProviders(<MyEntriesPage />);

      // No person id means we do not know WHOSE entries to load, so the page
      // must claim nothing. It previously rendered "Welcome!" here — telling a
      // cold-offline-booted exhibitor they had never entered a show while
      // their entries sat in IndexedDB.
      expect(await screen.findByText(/Getting your shows ready/i)).toBeInTheDocument();
      expect(screen.queryByText(/Welcome!/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add your first dog/i })).not.toBeInTheDocument();
      expect(getUserEntries).not.toHaveBeenCalled();
    });

    it('loads entries from the durable person id when role data is absent', async () => {
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });

      renderWithProviders(<MyEntriesPage />);

      // getUserEntries returns [] by default → zero-state, so assert the call
      // directly rather than waiting on a tablist that never renders.
      await waitFor(() => expect(getUserEntries).toHaveBeenCalledWith('person-1'));
    });

    it('routes exhibitor self check-in through the owner-scoped RPC mutation', async () => {
      const user = userEvent.setup();
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [buildSelfCheckinEntryRow()],
        error: null,
      });

      renderWithProviders(<MyEntriesPage />);

      expect(mockUseCheckInMutation).toHaveBeenCalledWith({ writer: 'self-checkin-rpc' });
      await submitSelfCheckin(user);

      await waitFor(() =>
        expect(mockCheckInMutateAsync).toHaveBeenCalledWith({
          entryId: 'entry-1',
          // My Entries models each class row as the concrete entry row, so
          // EntryClass.id is entry.id rather than the catalog class_id.
          classId: 'entry-1',
          newStatus: 'checked-in',
        })
      );
      // The success path is the ONLY path that may close the dialog. Pinned
      // here so the failure-path fix below cannot regress into closing it too.
      await waitFor(() =>
        expect(screen.queryByText('Update Check-In Status')).not.toBeInTheDocument()
      );
    });

    it('keeps the check-in dialog open and explains a failed check-in', async () => {
      // Regression: the page handler wrapped `updateEntryCheckIn` in a bare
      // `catch {}` labelled "Error handled in hook". The hook only logs and
      // rethrows, so swallowing it here resolved the promise CheckInStatusDialog
      // uses to decide success — the dialog closed as if the check-in saved
      // while the status silently reverted. On show day that means an exhibitor
      // believes their dog is checked in and is marked absent.
      const user = userEvent.setup();
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [buildSelfCheckinEntryRow()],
        error: null,
      });
      mockCheckInMutateAsync.mockRejectedValueOnce(
        new Error('We could not save your check-in. Please try again.')
      );

      renderWithProviders(<MyEntriesPage />);
      await submitSelfCheckin(user);

      await waitFor(() => expect(mockCheckInMutateAsync).toHaveBeenCalled());

      // The dialog must stay open, carrying the failure where the action was.
      expect(await screen.findByRole('alert')).toHaveTextContent(/could not save your check-in/i);
      expect(screen.getByText('Update Check-In Status')).toBeInTheDocument();
    });

    it('keeps a pending entry marked Payment Due under a paid order (MYK9-495)', async () => {
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [
          {
            id: 'entry-1',
            registration_id: 'reg-1',
            show_id: 'show-1',
            dog_id: 'dog-1',
            class_id: 'class-1',
            trial_id: 'trial-1',
            handler_id: 'person-1',
            entry_status: 'accepted',
            payment_status: 'pending',
            entry_fee: 30,
            check_in_status: 'checked-in',
            is_scored: false,
            result_status: null,
            search_time_seconds: null,
            total_faults: null,
            final_placement: null,
            submitted_at: '2026-06-01T12:00:00.000Z',
            created_at: '2026-06-01T12:00:00.000Z',
            updated_at: '2026-06-01T12:00:00.000Z',
            dog: { id: 'dog-1', name: 'Blakley', call_name: 'Blakley' },
            show: {
              id: 'show-1',
              name: 'A Trial',
              start_date: '2026-06-15',
              end_date: '2026-06-16',
              entry_close_date: '2026-06-01',
              venue: 'Test Venue',
              city: 'Portland',
              state: 'OR',
            },
            class: { id: 'class-1', name: 'Exterior Novice B', class_number: '104' },
            trial: { id: 'trial-1', trial_type: 'Scent Work' },
            registration: {
              id: 'reg-1',
              confirmation_number: 'MK9-000049',
              payment_status: 'paid_by_cash',
            },
          },
        ],
        error: null,
      });

      renderWithProviders(<MyEntriesPage />);

      await screen.findByText('A Trial');
      // A secretary recording payment on the order cascades `paid` down onto
      // its entry rows (the server's entries cascade), so an entry left at
      // `pending` under a `paid` enrollment is unreconciled debt — and
      // `enrollments` is one row per (show, handler) reused by every later
      // submission, so the order's status cannot vouch for it.
      // The show has ended relative to the suite clock, so the card renders the
      // past-debt treatment rather than a "Payment Due" chip. Either way it must
      // not read "Paid", and it must name the balance and a way to settle it.
      expect(screen.getAllByText(/outstanding balance/).length).toBeGreaterThan(0);
      expect(screen.getByText(/contact the club to settle/i)).toBeInTheDocument();
      expect(screen.queryByText('Paid')).not.toBeInTheDocument();
      // The balance is stated on the show card; no all-shows total sits above it.
      expect(screen.queryByTestId('entry-fee-balance')).not.toBeInTheDocument();
    });

    it('states money owed per show, with one Pay button each in Needs your attention and no all-shows total (MYK9-2030, MYK9-3294)', async () => {
      seedAuthWithPerson();
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: makeShowRows(2, {
          payment_status: 'pending',
          payment_method: 'credit_card',
          entry_fee: 30,
        }).map(row => ({
          ...row,
          show: { ...row.show, start_date: '2099-12-01', end_date: '2099-12-02' },
        })),
        error: null,
      });

      renderWithProviders(<MyEntriesPage />);

      await screen.findByText('Show 1');
      const attention = await screen.findByTestId('needs-attention');
      expect(within(attention).getAllByRole('link', { name: /^Finish paying for / })).toHaveLength(
        2
      );
      expect(screen.getAllByRole('link', { name: /Finish paying/ })).toHaveLength(2);
      expect(within(attention).getAllByText(/\$30\.00 in entry fees due/)).toHaveLength(2);
      expect(screen.getAllByTestId('show-balance-due')).toHaveLength(2);
      expect(screen.queryByTestId('entry-fee-balance')).not.toBeInTheDocument();
      expect(screen.queryByText('$60.00')).not.toBeInTheDocument();
      expect(screen.queryByText(/Finish Payment/)).not.toBeInTheDocument();
    });

    it('opens the result reveal from a resultEntryId query param when the result is visible', async () => {
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [makeResultRow()],
        error: null,
      });

      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?resultEntryId=entry-1');

      expect(await screen.findByRole('dialog', { name: /New result/i })).toBeInTheDocument();
      expect(screen.getAllByText('Ditto').length).toBeGreaterThan(0);
    });

    it('opens and closes the My Entries result reveal without hitting an update loop', async () => {
      const user = userEvent.setup();
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [makeResultRow()],
        error: null,
      });

      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries');

      // The reveal button is the class row's state column — no disclosure.
      await user.click(await screen.findByRole('button', { name: /New result/i }));

      expect(await screen.findByRole('dialog', { name: /New result/i })).toBeInTheDocument();
      expect(screen.getAllByText('Ditto').length).toBeGreaterThan(0);

      await user.click(screen.getByRole('button', { name: /Close/i }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /New result/i })).not.toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /New result/i })).not.toBeInTheDocument();
      expect(
        consoleErrorSpy.mock.calls.some(call =>
          call.some(arg => typeof arg === 'string' && arg.includes('Maximum update depth exceeded'))
        )
      ).toBe(false);

      consoleErrorSpy.mockRestore();
    });

    it('ignores a resultEntryId query param when the result is not visible', async () => {
      (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        userWithRoles: null,
        personId: 'person-1',
        personIdentityState: 'resolved',
        hasUsablePersonId: true,
        isAuthenticated: true,
      });
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        source: 'confirmed',
        data: [
          makeResultRow({
            id: 'entry-1',
            result_status: null,
            final_placement: null,
            class_results_released_at: null,
          }),
        ],
        error: null,
      });

      renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?resultEntryId=entry-1');

      expect(await screen.findByText('Class entries')).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: /New result/i })).not.toBeInTheDocument();
    });
  });
});

describe('Receipt Button Visibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      userWithRoles: null,
      isAuthenticated: true,
    });
  });

  it('should only show Receipt button for paid entries', () => {
    // This test validates the logic in the component
    // Receipt should show when: confirmationNumber exists AND payment is PAID_*
    const paidEntry = mockEntries[0]; // PAID_ONLINE
    const pendingEntry = mockEntries[1]; // PENDING

    // Paid entry should qualify for receipt
    const paidHasReceipt =
      paidEntry.confirmationNumber &&
      (paidEntry.paymentStatus === PaymentStatus.PAID_ONLINE ||
        paidEntry.paymentStatus === PaymentStatus.PAID_BY_CHECK ||
        paidEntry.paymentStatus === PaymentStatus.PAID_BY_CASH);
    expect(paidHasReceipt).toBe(true);

    // Pending entry should NOT qualify for receipt
    const pendingHasReceipt =
      pendingEntry.confirmationNumber &&
      (pendingEntry.paymentStatus === PaymentStatus.PAID_ONLINE ||
        pendingEntry.paymentStatus === PaymentStatus.PAID_BY_CHECK ||
        pendingEntry.paymentStatus === PaymentStatus.PAID_BY_CASH);
    expect(pendingHasReceipt).toBe(false);
  });
});

describe('Current Status Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      userWithRoles: null,
      isAuthenticated: true,
    });
  });

  it('should use direct status labels without progress bars or lifecycle steppers', async () => {
    seedLoadedEntry();
    const { container } = renderWithProviders(<MyEntriesPage />);

    await screen.findByRole('radiogroup', { name: /filter by entry status/i });

    // Should NOT have the old progress elements
    expect(screen.queryByText('Entry Progress')).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+%$/)).not.toBeInTheDocument(); // No percentage displays
    expect(container.querySelector('.entry-status-stepper')).not.toBeInTheDocument();
  });
});

describe('Add Dog panel survives page loading states', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: false });
    mockUseCurrentUserPersonId.mockReturnValue(null);
    seedAuthWithPerson();
  });

  // The page re-enters its loading branch on replication sync ticks, which are
  // driven by a timer the exhibitor can't see. If that branch returns early
  // above the dialogs, an in-progress Add Dog wizard is torn down and silently
  // reset to its first tab with an empty form.
  it('keeps the Add Dog panel mounted while entries are still loading', async () => {
    (getUserEntries as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));

    renderWithProviders(<MyEntriesPage />);

    expect(await screen.findByTestId('add-dog-panel')).toBeInTheDocument();
  });

  it('keeps the Add Dog panel mounted when entries fail to load', async () => {
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: null,
      error: new Error('network down'),
    });

    renderWithProviders(<MyEntriesPage />);

    expect(await screen.findByTestId('add-dog-panel')).toBeInTheDocument();
  });
});

/**
 * My Payments' per-row "Receipt" link arrives here carrying the order it came
 * from. Before the reader existed the link dropped the exhibitor into every
 * entry they had ever made; these assert the narrowing, the explanation, and
 * the way back out.
 */
describe('Receipt deep-link scope from My Payments', () => {
  const unscored = {
    is_scored: false,
    result_status: null,
    final_placement: null,
    class_results_released_at: null,
  };

  beforeEach(() => {
    mockViewportWidth(500);
    vi.clearAllMocks();
    localStorage.clear();
    mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: false });
    mockUseCurrentUserPersonId.mockReturnValue(null);
    seedAuthWithPerson();
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      source: 'confirmed',
      data: [
        makeResultRow(unscored),
        makeResultRow({
          ...unscored,
          id: 'entry-2',
          registration_id: 'reg-2',
          show_id: 'show-2',
          class_id: 'class-2',
          class: { id: 'class-2', name: 'Interior Novice A', class_number: '102' },
          show: {
            id: 'show-2',
            name: 'Autumn Classic',
            start_date: '2026-10-10',
            end_date: '2026-10-10',
            entry_close_date: '2026-10-01',
            venue_name: 'Fairgrounds',
            city: 'Denver',
            state: 'CO',
          },
          registration: { id: 'reg-2', confirmation_number: 'DEF456' },
        }),
      ],
      error: null,
    });
  });

  it('narrows the list to the order the link named, and says why', async () => {
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?showId=show-1&entryIds=entry-1');

    expect(await screen.findByText('Rocky Mountain Classic')).toBeInTheDocument();
    expect(screen.queryByText('Autumn Classic')).not.toBeInTheDocument();
    // A silently short list would read as "the rest of my entries are gone".
    expect(
      screen.getByText(/Showing 1 of 2 entries — the ones your payment for Rocky Mountain/)
    ).toBeInTheDocument();
  });

  it('restores the full list from the banner', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?showId=show-1&entryIds=entry-1');

    await screen.findByText('Rocky Mountain Classic');
    await user.click(screen.getByRole('button', { name: 'Show all entries' }));

    expect(await screen.findByText('Autumn Classic')).toBeInTheDocument();
    expect(screen.queryByText(/Showing 1 of 2 entries/)).not.toBeInTheDocument();
  });

  it('shows everything and admits the link is stale when nothing matches', async () => {
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?showId=gone&entryIds=gone');

    expect(await screen.findByText('Rocky Mountain Classic')).toBeInTheDocument();
    expect(screen.getByText('Autumn Classic')).toBeInTheDocument();
    expect(screen.getByText(/could not find the entries from that payment/)).toBeInTheDocument();
  });

  it('renders no scope banner on an ordinary visit', async () => {
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries');

    await screen.findByText('Rocky Mountain Classic');
    expect(screen.getByText('Autumn Classic')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show all entries' })).not.toBeInTheDocument();
  });

  /**
   * MYK9-420. The link already narrowed the list correctly; what it did not do
   * was state the payment. A walk searched the whole rendered destination for
   * the amount, the order id, a payment date and even the word "Receipt", and
   * found none of them — so a control labelled Receipt produced a filtered
   * list and no proof of payment.
   *
   * These render the PAGE, not the panel. `ScopedPaymentSummary.test.tsx`
   * already proves the component turns an order into figures; deleting its one
   * line from `index.tsx` would leave that file green and this surface exactly
   * as broken as it was found.
   */
  const stripeOrderRow = {
    id: 'order-1',
    created_at: '2026-09-06T12:00:00Z',
    paid_at: '2026-09-06T12:00:00Z',
    amount_cents: 3210,
    currency: 'usd',
    stripe_payment_intent_id: 'pi_3RwalkDog',
    status: 'succeeded',
    entry_ids: ['entry-1'],
    entry_subtotal_cents: 3000,
    platform_fee_cents: 210,
    refunded_cents: null,
    make_whole_refunded_cents: null,
    refunded_at: null,
  };

  const seedStripeOrder = (row: Record<string, unknown> | null) => {
    mockSupabase.from.mockImplementation((table: string) =>
      table === 'stripe_orders'
        ? createChainableQuery({ data: row, error: null })
        : createChainableQuery()
    );
  };

  it('states the amount, date and reference when the link names an order', async () => {
    seedStripeOrder(stripeOrderRow);
    renderWithProviders(
      <MyEntriesPage />,
      '/exhibitor/entries?orderId=order-1&showId=show-1&entryIds=entry-1'
    );

    // The figure the My Payments row that linked here showed.
    expect(await screen.findByText('$32.10')).toBeInTheDocument();
    expect(screen.getByText('Amount paid')).toBeInTheDocument();
    expect(screen.getByText(expectedLocalDate('2026-09-06T12:00:00Z'))).toBeInTheDocument();
    expect(screen.getByText('pi_3RwalkDog')).toBeInTheDocument();
    // The word the walk searched for and could not find anywhere on the page.
    expect(screen.getByRole('heading', { name: 'Receipt' })).toBeInTheDocument();
  });

  it('states the refund rather than the gross alone', async () => {
    seedStripeOrder({ ...stripeOrderRow, refunded_cents: 1000 });
    renderWithProviders(
      <MyEntriesPage />,
      '/exhibitor/entries?orderId=order-1&showId=show-1&entryIds=entry-1'
    );

    expect(await screen.findByText('$22.10')).toBeInTheDocument();
    expect(screen.getByText('Net paid')).toBeInTheDocument();
    expect(screen.getByText('Partially refunded')).toBeInTheDocument();
    expect(screen.getByText('-$10.00')).toBeInTheDocument();
  });

  it('states the payment even when no entry row has replicated yet', async () => {
    // The cold/offline arrival. `entries.length === 0` takes the
    // FirstRunZeroState branch, so a panel mounted inside the entries section
    // would be invisible in exactly the case the deep-linked read exists for —
    // and the exhibitor would be told they have never entered a show, over a
    // payment they just made.
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });
    seedStripeOrder(stripeOrderRow);
    renderWithProviders(
      <MyEntriesPage />,
      '/exhibitor/entries?orderId=order-1&showId=show-1&entryIds=entry-1'
    );

    expect(await screen.findByText('$32.10')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Receipt' })).toBeInTheDocument();
  });

  /**
   * Every branch of `renderBody()`, because an arriving exhibitor can land on
   * any of them and the first fix for this covered only one. Loading is the
   * cold/offline boot, error is a failed first load with nothing cached, and
   * the zero state is an order whose rows have not replicated. The payment read
   * depends on none of them.
   */
  it('states the payment while the entries list is still loading', async () => {
    // A never-settling entries read holds renderBody on the skeleton.
    (getUserEntries as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));
    seedStripeOrder(stripeOrderRow);
    renderWithProviders(
      <MyEntriesPage />,
      '/exhibitor/entries?orderId=order-1&showId=show-1&entryIds=entry-1'
    );

    expect(await screen.findByText('$32.10')).toBeInTheDocument();
  });

  it('states the payment when the entries list fails to load', async () => {
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: null,
      error: new Error('offline'),
    });
    seedStripeOrder(stripeOrderRow);
    renderWithProviders(
      <MyEntriesPage />,
      '/exhibitor/entries?orderId=order-1&showId=show-1&entryIds=entry-1'
    );

    expect(await screen.findByText('$32.10')).toBeInTheDocument();
  });

  it('shows no payment panel when the scope link carries no order', async () => {
    seedStripeOrder(stripeOrderRow);
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?showId=show-1&entryIds=entry-1');

    await screen.findByText('Rocky Mountain Classic');
    expect(screen.queryByRole('heading', { name: 'Receipt' })).not.toBeInTheDocument();
    expect(screen.queryByText('$32.10')).not.toBeInTheDocument();
  });
});

/**
 * MYK9-417. My Shows read the waitlist from two places that never spoke:
 * the `Waitlist` chip and its list from `entries` (via `isWaitlistEntry`), the
 * "My Waitlist Positions" section from the `waitlist_entries` table. An
 * exhibitor holding position #1 was shown a `Waitlist 0` chip and, on clicking
 * it, "No waitlisted entries … Nothing to do here right now" — printed inches
 * above the live position it denied.
 *
 * These render the PAGE, not the resolver, on purpose: the pure rule is pinned
 * in waitlistSurface.test.ts, and a fix that never reaches the chip, the empty
 * state or the section would pass that file and change nothing here.
 */
describe('Waitlist positions with no waitlisted entry row (MYK9-417)', () => {
  /** The reproduction's shape: an entry that is NOT waitlisted... */
  const submittedEntry = {
    is_scored: false,
    result_status: null,
    final_placement: null,
    class_results_released_at: null,
    entry_status: 'submitted',
  };

  /** ...beside the exhibitor's one and only `waitlist_entries` row. */
  const junisPosition = {
    id: 'waitlist-1',
    classId: 'class-32',
    className: 'Interior Advanced',
    showName: 'Heartland Scent Work Classic',
    exhibitorId: 'exhibitor-1',
    exhibitorName: 'Test User',
    dogId: null,
    dogName: 'Juni',
    handlerId: null,
    position: 1,
    status: 'waiting',
    offeredAt: null,
    offerExpiresAt: null,
    promotedEntryId: null,
    createdAt: '2026-09-01T12:00:00.000Z',
  };

  const seedPosition = (entries: unknown[], activePositionCount = entries.length) =>
    mockUseMyWaitlistEntries.mockReturnValue({
      entries,
      activePositionCount,
      isLoading: false,
      error: null,
      withdraw: { mutate: vi.fn(), isPending: false },
      startPayment: {
        mutate: vi.fn(),
        isPending: false,
        isError: false,
        error: null,
        variables: undefined,
      },
      decline: {
        mutate: vi.fn(),
        isPending: false,
        isError: false,
        error: null,
        variables: undefined,
      },
      refetchWaitlistOffers: vi.fn(),
    });

  const waitlistChip = () =>
    within(screen.getByRole('radiogroup', { name: /filter by entry status/i })).getByRole('radio', {
      name: /waitlist/i,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: false });
    mockUseCurrentUserPersonId.mockReturnValue(null);
    seedAuthWithPerson();
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: makeShowRows(3, submittedEntry),
      error: null,
    });
    seedPosition([junisPosition]);
  });

  // `vi.clearAllMocks()` clears call history but NOT return-value overrides
  // (see the note in the first describe), so a seeded position would otherwise
  // follow this file into whichever describe runs next.
  afterEach(() => {
    seedPosition([]);
  });

  it('counts the position on the Waitlist chip', async () => {
    renderWithProviders(<MyEntriesPage />);

    await screen.findByRole('radiogroup', { name: /filter by entry status/i });
    // The bug read "Waitlist 0" with Juni sitting at #1 below it.
    expect(waitlistChip()).toHaveTextContent(/^Waitlist\s*1$/);
  });

  it('shows the position — not the "nothing to do" empty state — under the Waitlist filter', async () => {
    const user = userEvent.setup();
    // Arrive on an old `?tab=` link so the When row is on screen, then go back to All:
    // its count must still include the position under the Waitlist filter.
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

    await screen.findByRole('radiogroup', { name: /filter by entry status/i });
    await user.click(
      within(screen.getByRole('radiogroup', { name: /filter by time/i })).getByRole('radio', {
        name: /^all/i,
      })
    );
    await user.click(waitlistChip());

    expect(await screen.findByText('My Waitlist Positions')).toBeInTheDocument();
    expect(screen.getByText('Juni')).toBeInTheDocument();
    const filteredSection = screen.getByTestId('entries-filter-section');
    const timeAxis = within(filteredSection).getByRole('radiogroup', { name: /filter by time/i });
    expect(within(timeAxis).getByRole('radio', { name: /^all\s*1$/i })).toBeInTheDocument();
    expect(within(filteredSection).getByText('My Waitlist Positions')).toBeInTheDocument();
    expect(within(filteredSection).getByRole('status')).toHaveTextContent('1 waitlist position');
    expect(screen.getAllByText('My Waitlist Positions')).toHaveLength(1);
    // The sentence the page had no business saying.
    expect(screen.queryByText('No waitlisted entries')).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing to do here right now/)).not.toBeInTheDocument();
  });

  it('keeps the empty state for an exhibitor who genuinely holds no position', async () => {
    // The other half of the same rule: suppressing the copy unconditionally
    // would trade one wrong answer for a blank space.
    seedPosition([]);
    const user = userEvent.setup();
    renderWithProviders(<MyEntriesPage />);

    await screen.findByRole('radiogroup', { name: /filter by entry status/i });
    expect(waitlistChip()).toHaveTextContent(/^Waitlist\s*0$/);
    await user.click(waitlistChip());

    expect(await screen.findByText('No waitlisted entries')).toBeInTheDocument();
    expect(screen.queryByText('My Waitlist Positions')).not.toBeInTheDocument();
  });

  it('explains a deep-linked expired offer without counting it on the chip', async () => {
    // `?waitlistOffer=` pulls a terminal row into the display list so the
    // section can say what happened to it. The exhibitor no longer holds that
    // position, so the chip must not claim they do.
    // jsdom implements no layout, so the focused-offer effect's scrollIntoView
    // is undefined and throws through the whole render.
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    seedPosition([{ ...junisPosition, status: 'expired' }], 0);
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?waitlistOffer=waitlist-1');

    await screen.findByRole('radiogroup', { name: /filter by entry status/i });
    expect(waitlistChip()).toHaveTextContent(/^Waitlist\s*0$/);
    expect(screen.getByText('My Waitlist Positions')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('entries-filter-section')).getByRole('status')
    ).toHaveTextContent('1 waitlist offer update');
    const user = userEvent.setup();
    await user.click(waitlistChip());
    expect(
      within(screen.getByTestId('entries-filter-section')).getByRole('status')
    ).toHaveTextContent(/^1 waitlist offer update$/);
  });

  it('does not greet an exhibitor who holds a position as brand new', async () => {
    // `add_to_waitlist` needs no entry row, so a position can be an
    // exhibitor's ONLY standing. "Welcome! Let's get you set up" printed above
    // a live #1 is the same contradiction, one branch up.
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });
    renderWithProviders(<MyEntriesPage />);

    expect(await screen.findByText('My Waitlist Positions')).toBeInTheDocument();
    expect(screen.getByText('Juni')).toBeInTheDocument();
    expect(screen.queryByText(/Welcome! Let’s get you set up/)).not.toBeInTheDocument();
    expect(screen.queryByText(/You haven’t entered any shows yet/)).not.toBeInTheDocument();
  });

  it('announces the held position in All and Upcoming, even with no entry row', async () => {
    // No entries at all, so the rail is hidden by default (MYK9-1286); the Upcoming deep link
    // brings it up and the latch keeps it for the switch to All.
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });
    const user = userEvent.setup();
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?tab=upcoming');

    const section = await screen.findByTestId('entries-filter-section');
    const timeAxis = within(section).getByRole('radiogroup', { name: /filter by time/i });
    expect(within(section).getByRole('status')).toHaveTextContent('1 waitlist position');
    await user.click(within(timeAxis).getByRole('radio', { name: /^all/i }));
    expect(within(timeAxis).getByRole('radio', { name: /^all\s*1$/i })).toBeInTheDocument();
    expect(within(section).getByRole('status')).toHaveTextContent('1 waitlist position');
  });

  it('keeps focus on status chips after the deep-linked offer has received focus', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    seedPosition([{ ...junisPosition, status: 'expired' }], 0);
    const user = userEvent.setup();
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?waitlistOffer=waitlist-1');

    const focusedOffer = await screen.findByRole('region', { name: /waitlist offer for Juni/i });
    // WAIT for focus; do not assert it on arrival (MYK9-605). The section
    // commits outside `act` once the entries read resolves, and the focus
    // effect in WaitListSection runs in a later task, so `findByRole` can return
    // the region before it is focused: measured 1 in 6 concurrent coverage runs
    // with focus still on <body> at find time, focused a few ms later. The
    // offer's "expired" state is the fixture's `status`, not a clock: no
    // `offerExpiresAt` is set, so nothing here can expire mid-test.
    await waitFor(() => expect(focusedOffer).toHaveFocus());
    expect(focusedOffer).toHaveClass('focus:ring-2');
    await user.click(waitlistChip());
    expect(waitlistChip()).toHaveFocus();
    const anyChip = within(
      screen.getByRole('radiogroup', { name: /filter by entry status/i })
    ).getByRole('radio', { name: /any status/i });
    await user.click(anyChip);
    expect(anyChip).toHaveFocus();
  });

  it('still greets a genuinely brand-new exhibitor as brand new', async () => {
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });
    seedPosition([]);
    renderWithProviders(<MyEntriesPage />);

    expect(await screen.findByText(/Welcome! Let’s get you set up/)).toBeInTheDocument();
    expect(screen.queryByText('My Waitlist Positions')).not.toBeInTheDocument();
  });

  it('explains itself rather than going blank when a filter hides the only position', async () => {
    // Suppressing the first-run state for a waitlist-only exhibitor must not
    // leave them with nothing: under `?status=accepted` the section is hidden
    // by design, so the filters and the matching empty state have to be there.
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });
    renderWithProviders(<MyEntriesPage />, '/exhibitor/entries?status=accepted');

    expect(await screen.findByText('No accepted entries yet')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: /filter by entry status/i })).toBeInTheDocument();
    // The position is still countable from here, one click away.
    expect(waitlistChip()).toHaveTextContent(/^Waitlist\s*1$/);
    expect(screen.queryByText('My Waitlist Positions')).not.toBeInTheDocument();
  });

  it('hides the positions section behind a status filter that excludes them', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyEntriesPage />);

    await screen.findByRole('radiogroup', { name: /filter by entry status/i });
    expect(screen.getByText('My Waitlist Positions')).toBeInTheDocument();

    const statusAxis = screen.getByRole('radiogroup', { name: /filter by entry status/i });
    await user.click(within(statusAxis).getByRole('radio', { name: /accepted/i }));

    // Leaving it up under Accepted is the same contradiction pointing the
    // other way: a section the active filter says should not be there.
    await waitFor(() =>
      expect(screen.queryByText('My Waitlist Positions')).not.toBeInTheDocument()
    );
  });

  describe('declining an offered spot (MYK9-1839)', () => {
    // Confirming runs the page's real `onDecline`, which sets `?waitlistOffer=` and
    // fires the focus-scroll effect; jsdom has no `scrollIntoView`.
    let priorScrollIntoView: PropertyDescriptor | undefined;
    beforeEach(() => {
      priorScrollIntoView = Object.getOwnPropertyDescriptor(
        HTMLElement.prototype,
        'scrollIntoView'
      );
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: vi.fn(),
      });
    });
    afterEach(() => {
      if (priorScrollIntoView) {
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', priorScrollIntoView);
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
      }
    });

    const seedOffer = () => {
      const decline = {
        mutate: vi.fn(),
        isPending: false,
        isError: false,
        error: null,
        variables: undefined,
      };
      mockUseMyWaitlistEntries.mockReturnValue({
        ...WAITLIST_NONE,
        entries: [
          {
            ...junisPosition,
            status: 'offered',
            joinedVia: 'online',
            offeredAt: '2026-09-02T12:00:00.000Z',
            offerExpiresAt: '2999-01-01T12:00:00.000Z',
            promotedEntryId: 'entry-1',
          },
        ],
        activePositionCount: 1,
        decline,
      });
      return decline;
    };

    it('asks first, and sends nothing until the exhibitor confirms', async () => {
      const decline = seedOffer();
      const user = userEvent.setup();
      renderWithProviders(<MyEntriesPage />);

      await user.click(await screen.findByRole('button', { name: /^Decline the spot for Juni/ }));

      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText('Give up this spot?')).toBeInTheDocument();
      expect(dialog).toHaveTextContent('Interior Advanced');
      expect(dialog).toHaveTextContent('You cannot get it back.');
      expect(decline.mutate).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole('button', { name: 'Give up spot' }));
      expect(decline.mutate).toHaveBeenCalledTimes(1);
      expect(decline.mutate).toHaveBeenCalledWith('waitlist-1');
    });

    it('leaves the offer as it was when the exhibitor keeps the spot', async () => {
      const decline = seedOffer();
      const user = userEvent.setup();
      renderWithProviders(<MyEntriesPage />);

      await user.click(await screen.findByRole('button', { name: /^Decline the spot for Juni/ }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Keep my spot' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(decline.mutate).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /^Decline the spot for Juni/ })).toBeEnabled();
      expect(screen.getByRole('button', { name: /^Review price and pay/ })).toBeEnabled();
    });
  });

  describe('leaving the waitlist (MYK9-1842)', () => {
    const seedWaiting = () => {
      const withdraw = { mutate: vi.fn(), isPending: false };
      mockUseMyWaitlistEntries.mockReturnValue({ ...WAITLIST_NONE, withdraw });
      seedPosition([junisPosition]);
      mockUseMyWaitlistEntries.mockReturnValue({
        ...mockUseMyWaitlistEntries(),
        withdraw,
      });
      return withdraw;
    };

    it('asks first, and sends nothing until the exhibitor confirms', async () => {
      const withdraw = seedWaiting();
      const user = userEvent.setup();
      renderWithProviders(<MyEntriesPage />);

      await user.click(await screen.findByRole('button', { name: 'Leave waitlist' }));

      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText('Leave the waitlist?')).toBeInTheDocument();
      expect(dialog).toHaveTextContent(
        'Juni will lose its place in line for Interior Advanced. You cannot get that place back.'
      );
      expect(withdraw.mutate).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole('button', { name: 'Leave waitlist' }));
      expect(withdraw.mutate).toHaveBeenCalledTimes(1);
      expect(withdraw.mutate).toHaveBeenCalledWith('waitlist-1');
    });

    it('leaves the position as it was when the exhibitor stays on the list', async () => {
      const withdraw = seedWaiting();
      const user = userEvent.setup();
      renderWithProviders(<MyEntriesPage />);

      await user.click(await screen.findByRole('button', { name: 'Leave waitlist' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Stay on the list' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(withdraw.mutate).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Leave waitlist' })).toBeEnabled();
      expect(screen.getByText('Juni')).toBeInTheDocument();
    });
  });
});

describe('Draw requests and the empty states (MYK9-3075)', () => {
  const noEntries = () =>
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
      error: null,
      source: 'confirmed',
    });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseDogsByOwnerQuery.mockReturnValue({ data: [], isLoading: false });
    mockUseCurrentUserPersonId.mockReturnValue(null);
    seedAuthWithPerson();
  });

  afterEach(() => {
    drawState.value = { ...drawState.value, mayHaveRequests: false, unavailable: false };
  });

  it('keeps the first-run welcome away while draw requests may exist', async () => {
    noEntries();
    drawState.value = { ...drawState.value, mayHaveRequests: true };
    renderWithProviders(<MyEntriesPage />);

    await screen.findByRole('heading', { name: 'My Shows' });
    expect(screen.queryByText(/Welcome! Let’s get you set up/)).not.toBeInTheDocument();
    expect(screen.queryByText(/haven't entered any shows yet/)).not.toBeInTheDocument();
  });

  it('still explains a filter that matches nothing for an exhibitor with draw requests', async () => {
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: makeShowRows(3, { entry_status: 'submitted' }),
      error: null,
    });
    drawState.value = { ...drawState.value, mayHaveRequests: true };
    const user = userEvent.setup();
    renderWithProviders(<MyEntriesPage />);

    const statusAxis = await screen.findByRole('radiogroup', { name: /filter by entry status/i });
    await user.click(within(statusAxis).getByRole('radio', { name: /waitlist/i }));

    expect(await screen.findByText('No waitlisted entries')).toBeInTheDocument();
  });

  it('shows the could-not-load note with Try again when the read did not finish', async () => {
    noEntries();
    drawState.value = { ...drawState.value, mayHaveRequests: true, unavailable: true };
    renderWithProviders(<MyEntriesPage />);

    expect(await screen.findByTestId('draw-requests-unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
