import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ShowExhibitorView, type ShowExhibitorViewProps } from '../ShowExhibitorView';
import type { ShowPageTabsProps } from '../showPageTabsProps';
import { LayoutDashboard } from 'lucide-react';
import type { Show } from '@/types/show-types';
import type { EntryStatusInfo } from '@/utils/entryStatusUtils';

// Lightweight passthrough mocks for shell primitives; this suite verifies the
// exhibitor view's OWN behavior (CTAs, entry-status badge, body branching).
vi.mock('@/components/common/PageShell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/common/PageHeader', () => ({
  PageHeader: ({
    breadcrumbs = [],
    omitTitle,
  }: {
    breadcrumbs?: Array<{ label: string; href: string }>;
    omitTitle?: boolean;
  }) => (
    <nav aria-label="Breadcrumb" data-omit-title={String(Boolean(omitTitle))}>
      {breadcrumbs.map(crumb => (
        <a key={crumb.href} href={crumb.href}>
          {crumb.label}
        </a>
      ))}
    </nav>
  ),
}));
vi.mock('@/components/common/LoadingSkeleton', () => ({
  LoadingSkeleton: () => <div data-testid="loading-skeleton" />,
}));
// The card above the tabs has its own tests.
vi.mock('@/components/shows/ShowDetails/ExhibitorStateCard', () => ({
  ExhibitorStateCard: () => null,
}));
vi.mock('@/components/shows/tabs/ExhibitorScheduleTab', () => ({
  ExhibitorScheduleTab: ({ hasUserEntries }: { hasUserEntries: boolean }) => (
    <div data-testid="schedule-tab" data-has-entries={String(hasUserEntries)}>
      schedule
    </div>
  ),
}));
vi.mock('@/components/shows/tabs/ExhibitorShowInfoTab', () => ({
  ExhibitorShowInfoTab: ({ isAuthenticated }: { isAuthenticated: boolean }) => (
    <div data-testid="info-tab" data-authenticated={String(isAuthenticated)}>
      info
    </div>
  ),
}));
vi.mock('@/components/shows/tabs/MyEntriesTab', () => ({
  MyEntriesTab: () => <div data-testid="my-entries-tab">my entries</div>,
}));
const { volunteer } = vi.hoisted(() => ({
  volunteer: { status: 'none' as string, offer: vi.fn(), withdraw: vi.fn() },
}));
const { auth } = vi.hoisted(() => ({
  auth: { user: { id: 'u1', is_anonymous: false } as object | null, loading: false },
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => auth }));
vi.mock('@/hooks/queries/useVolunteerOffer', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useVolunteerOffer')>()),
  useVolunteerOfferStatus: () => ({ data: volunteer.status }),
  useVolunteerOfferActions: () => ({
    offer: { mutate: volunteer.offer, isPending: false },
    withdraw: { mutate: volunteer.withdraw, isPending: false },
  }),
}));
beforeEach(() => {
  auth.user = { id: 'u1', is_anonymous: false };
  auth.loading = false;
  volunteer.status = 'none';
  volunteer.offer.mockClear();
  volunteer.withdraw.mockClear();
});

vi.mock('@/components/shows/tabs/showResults/YourShowResults', () => ({
  YourShowResults: ({ showStatus }: { showStatus?: string }) => (
    <div data-testid="your-results" data-show-status={showStatus} />
  ),
}));
vi.mock('@/components/results/ShowResultsTab', () => ({
  ShowResultsTab: ({ showStatus }: { showStatus?: string }) => (
    <div data-testid="results-tab" data-show-status={showStatus}>
      results
    </div>
  ),
}));

function makeShow(): Show {
  return { id: 'show-1', name: 'Test Show', clubId: 'club-1', clubName: 'Bergen KC' } as Show;
}

function makeEntryStatus(overrides: Partial<EntryStatusInfo> = {}): EntryStatusInfo {
  return {
    status: 'accepting',
    label: 'Accepting Entries',
    description: 'Entries are open',
    canEnter: true,
    ...overrides,
  };
}

function makeTabs(overrides: Partial<ShowPageTabsProps> = {}): ShowPageTabsProps {
  return {
    show: makeShow(),
    tabs: [{ id: 'schedule', label: 'Schedule', icon: LayoutDashboard }],
    activeTab: 'schedule',
    onTabChange: vi.fn(),
    canManageShow: false,
    isAuthenticated: true,
    hasUserEntries: false,
    judges: [],
    classes: [],
    trials: [],
    trialStats: {},
    ...overrides,
  };
}

function LocationProbe() {
  const { search, hash } = useLocation();
  return <span data-testid="location">{`${search}${hash}`}</span>;
}

/** The header's secondary actions live behind one menu (MYK9-3462). */
function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /^Show actions for/ }));
}

function renderView(overrides: Partial<ShowExhibitorViewProps> = {}) {
  const props: ShowExhibitorViewProps = {
    show: makeShow(),
    breadcrumbs: [],
    entryStatus: makeEntryStatus(),
    hasUserEntries: false,
    onRegister: vi.fn(),
    isManagementSection: false,
    isWaitingForEntryDefault: false,
    tabs: makeTabs(),
    ...overrides,
  };
  render(
    <MemoryRouter initialEntries={['/shows/show-1']}>
      <Routes>
        <Route
          path="/shows/:id"
          element={
            <>
              <ShowExhibitorView {...props} />
              <LocationProbe />
            </>
          }
        >
          <Route index element={<div data-testid="outlet-child">section</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
  return props;
}

describe('ShowExhibitorView detail-page header (MYK9-930)', () => {
  it('links the hero to the host club and the breadcrumb up to Shows', () => {
    renderView({
      breadcrumbs: [
        { label: 'Shows', href: '/shows' },
        { label: 'Test Show', href: '/shows/show-1' },
      ],
      heroViewer: 'account',
    });
    expect(screen.getByRole('link', { name: 'Bergen KC' })).toHaveAttribute(
      'href',
      '/clubs/club-1'
    );
    expect(screen.getByRole('link', { name: 'Shows' })).toHaveAttribute('href', '/shows');
  });

  it('shows the club as plain text for a viewer who is not a signed-in account', () => {
    renderView({ heroViewer: 'public' });
    expect(screen.queryByRole('link', { name: 'Bergen KC' })).toBeNull();
    expect(screen.getByText('Bergen KC')).toBeInTheDocument();
  });

  it('lets the one show header own the page h1, with no second heading', () => {
    renderView();
    expect(screen.getByRole('heading', { level: 1, name: 'Test Show' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveAttribute(
      'data-omit-title',
      'true'
    );
  });

  it('lets a long show name wrap on a phone instead of truncating it', () => {
    renderView();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Test Show' });
    expect(h1).not.toHaveClass('truncate');
    expect(h1).not.toHaveClass('whitespace-nowrap');
  });

  it('shows no club link for a show with no host club', () => {
    renderView({ show: { id: 'show-1', name: 'Test Show' } as Show });
    expect(screen.queryByRole('link', { name: 'Bergen KC' })).toBeNull();
  });
});

describe('ShowExhibitorView', () => {
  it('does not expose the management Edit action to exhibitors', () => {
    renderView();

    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows the "See classes" deep-link to the Classes section of Schedule', () => {
    const tabs = makeTabs({ classes: [{ id: 'c1' }] as ShowPageTabsProps['classes'] });
    renderView({ tabs });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /see classes/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('?tab=schedule#classes');
  });

  it('omits the "See classes" link when the show has no classes', () => {
    renderView({ tabs: makeTabs({ classes: [] }), hasUserEntries: true });
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /see classes/i })).toBeNull();
  });

  it('shows "Enter This Show" when entries are open and the user has none', () => {
    renderView({ entryStatus: makeEntryStatus({ canEnter: true }), hasUserEntries: false });
    expect(screen.getByRole('button', { name: 'Enter This Show' })).toBeInTheDocument();
  });

  it('shows "Add Entry" when entries are open and the user already entered', () => {
    renderView({ entryStatus: makeEntryStatus({ canEnter: true }), hasUserEntries: true });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Add entry' })).toBeInTheDocument();
  });

  it('shows "View Entry" when entries are closed but the user has entries', () => {
    renderView({
      entryStatus: makeEntryStatus({ canEnter: false, label: 'Closed' }),
      hasUserEntries: true,
    });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'View entry' })).toBeInTheDocument();
  });

  it('shows no entry CTA when entries are closed and the user has none', () => {
    renderView({
      entryStatus: makeEntryStatus({ canEnter: false, label: 'Closed' }),
      hasUserEntries: false,
    });
    expect(screen.queryByRole('button', { name: /enter this show/i })).toBeNull();
    const menu = screen.queryByRole('button', { name: /^Show actions for/ });
    if (menu) openMenu();
    expect(screen.queryByRole('menuitem', { name: /add entry|view entry/i })).toBeNull();
  });

  it('renders the entry status in the header', () => {
    renderView({ entryStatus: makeEntryStatus({ label: 'Closing Soon', status: 'closing_soon' }) });
    expect(screen.getByTestId('entry-status')).toHaveTextContent('Closing Soon');
  });

  it('uses the same ShowHeader as the secretary: no entry count, no big date block', () => {
    renderView();
    expect(screen.queryByText(/12 entries/)).toBeNull();
    expect(screen.queryByTestId('detail-hero')).toBeNull();
  });

  it('does not repeat "closed" under the header badge (MYK9-3463)', () => {
    renderView({
      entryStatus: makeEntryStatus({ canEnter: false, status: 'closed' }),
    });
    expect(screen.queryByTestId('closed-message')).toBeNull();
  });

  it('surfaces the closed message when entries cannot be entered', () => {
    renderView({
      entryStatus: makeEntryStatus({
        canEnter: false,
        status: 'cancelled',
        description: 'This show was cancelled',
      }),
    });
    expect(screen.getByTestId('closed-message')).toHaveTextContent('This show was cancelled');
  });

  it('renders the section Outlet (not the tabs) on a management-section URL', () => {
    renderView({ isManagementSection: true });
    expect(screen.getByTestId('outlet-child')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-tab')).toBeNull();
  });

  it('renders a loading skeleton (not the tabs) while the default tab is resolving', () => {
    renderView({ isWaitingForEntryDefault: true });
    expect(screen.getByTestId('loading-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-tab')).toBeNull();
  });

  it('renders the shared tabs in the normal case', () => {
    renderView();
    expect(screen.getByTestId('schedule-tab')).toBeInTheDocument();
  });

  it('passes the entry context to Schedule', () => {
    renderView({ hasUserEntries: true });
    expect(screen.getByTestId('schedule-tab')).toHaveAttribute('data-has-entries', 'true');
  });

  it('passes the audience to Show Info', () => {
    renderView({ tabs: makeTabs({ activeTab: 'info', isAuthenticated: true }) });
    expect(screen.getByTestId('info-tab')).toHaveAttribute('data-authenticated', 'true');
  });

  it('routes the My Entries tab to MyEntriesTab for a signed-in exhibitor', () => {
    renderView({ tabs: makeTabs({ activeTab: 'my-entries' }) });
    expect(screen.getByTestId('my-entries-tab')).toBeInTheDocument();
  });

  it("hands the Results tab, and the entrant's own results, the status the header shows", async () => {
    renderView({
      show: { ...makeShow(), status: 'cancelled' } as Show,
      tabs: makeTabs({ activeTab: 'results', exhibitorEntryDataState: 'error' }),
    });
    expect(await screen.findByTestId('results-tab')).toHaveAttribute(
      'data-show-status',
      'cancelled'
    );
    expect(screen.getByTestId('your-results')).toHaveAttribute('data-show-status', 'cancelled');
  });

  it('does not render My Entries for a signed-out visitor', () => {
    renderView({ tabs: makeTabs({ activeTab: 'my-entries', isAuthenticated: false }) });
    expect(screen.queryByTestId('my-entries-tab')).toBeNull();
  });

  it('has no Overview, Trials or Classes body any more', () => {
    renderView({ tabs: makeTabs({ activeTab: 'trials' }) });
    expect(screen.queryByTestId('schedule-tab')).toBeNull();
  });
});

describe('ShowExhibitorView volunteer offer (MYK9-2331)', () => {
  const published = { ...makeShow(), status: 'published' } as Show;

  it('offers from the menu to an exhibitor who already has entries', () => {
    renderView({ hasUserEntries: true, show: published });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Volunteer at this show' }));
    expect(volunteer.offer).toHaveBeenCalledTimes(1);
  });

  it('says they offered, and takes the offer back from the menu', () => {
    volunteer.status = 'offered';
    renderView({ hasUserEntries: true, show: published });
    expect(screen.getByText(/You offered to volunteer/)).toBeInTheDocument();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Take back my offer' }));
    expect(volunteer.withdraw).toHaveBeenCalledTimes(1);
  });

  it('offers nothing while the session is still being read', () => {
    auth.user = null;
    auth.loading = true;
    renderView({ hasUserEntries: true, show: published });
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /volunteer/i })).not.toBeInTheDocument();
  });

  it('hides it once the show is over', () => {
    renderView({ hasUserEntries: true, show: { ...makeShow(), status: 'completed' } as Show });
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /volunteer/i })).not.toBeInTheDocument();
  });
});

describe('ShowExhibitorView style accent (MYK9-3365)', () => {
  it('carries the show style into an entered exhibitor header', () => {
    renderView({ hasUserEntries: true });
    expect(document.querySelector('[data-show-style]')).not.toBeNull();
  });

  it.each(['monogram', 'banner'] as const)(
    '%s keeps the entry status on the app ground, so it reads in either theme',
    style => {
      renderView({ hasUserEntries: true, show: { ...makeShow(), style } });
      expect(screen.getByTestId('entry-status').parentElement?.className).toContain(
        'bg-background'
      );
    }
  );

  it('leaves the header plain for someone with no entry', () => {
    renderView({ hasUserEntries: false });
    expect(document.querySelector('[data-show-style]')).toBeNull();
  });
});

describe('ShowExhibitorView your results (MYK9-3365)', () => {
  const results = (entries: unknown[]) =>
    renderView({
      hasUserEntries: false,
      tabs: makeTabs({
        tabs: [{ id: 'results', label: 'Results', icon: LayoutDashboard }],
        activeTab: 'results',
        exhibitorEntryRows: entries as never,
      }),
    });

  it('stays after the last run, when no entry is active any more', () => {
    results([{ id: 'e1' }]);
    expect(screen.getByTestId('your-results')).toBeInTheDocument();
  });

  it('is left out for someone who never entered', () => {
    results([]);
    expect(screen.queryByTestId('your-results')).not.toBeInTheDocument();
  });
});
