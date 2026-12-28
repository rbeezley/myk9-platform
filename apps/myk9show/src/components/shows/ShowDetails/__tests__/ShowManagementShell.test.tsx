import { useEffect, useRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShowManagementShell, type ShowManagementShellProps } from '../ShowManagementShell';
import {
  SHOW_HEADER_CLASS,
  SHOW_HEADER_HEIGHT_VAR,
  SHOW_TAB_STRIP_CLASS,
} from '../showStickyLayout';
import type { ShowPageTabsProps } from '../showPageTabsProps';
import { buildShowManagementTabDefs } from '@/pages/ShowDetailsPage.tabDefs';
import type { Show } from '@/types/show-types';
import { generatedPremium } from '@/features/premium/__tests__/fixtures/generatedPremium';
import { requestJudgeListScroll } from '@/features/show-map/cockpit/useScrollToClassSelection';

const saveHarness = vi.hoisted(() => ({
  updateShow: vi.fn(),
  runPublish: vi.fn(),
  persistJudges: vi.fn(),
  facts: vi.fn(),
  judgesSynced: vi.fn(),
  showSynced: vi.fn(),
  refresh: vi.fn().mockResolvedValue(undefined),
  payload: undefined as Record<string, unknown> | undefined,
}));

vi.mock('@/features/show-map/cockpit/useScrollToClassSelection', () => ({
  requestJudgeListScroll: vi.fn(),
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
vi.mock('@/features/premium/premiumPublishCoordinator', () => ({
  premiumPublishDraftKey: () => 'draft-key',
  runPremiumPublishOperation: saveHarness.runPublish,
}));
vi.mock('@/features/premium/fetchPremium', () => ({
  fetchPremiumFacts: (...args: unknown[]) => saveHarness.facts(...args),
}));
vi.mock('@/services/database/judges', () => ({
  saveShowJudgeChanges: saveHarness.persistJudges,
  fetchShowJudgesForPublish: saveHarness.judgesSynced,
}));
vi.mock('../refreshShowBeforeSave', () => ({
  refreshShowBeforeSave: (...args: unknown[]) => saveHarness.refresh(...args),
}));
vi.mock('@/features/premium/waitForShowSync', () => ({
  waitForShowSync: (...args: unknown[]) => saveHarness.showSynced(...args),
}));

// Who is looking: Delete show is offered only to the viewer soft_delete_show admits.
const authHarness = vi.hoisted(() => ({
  userWithRoles: { roles: ['site_admin'], scopes: [] } as {
    roles: string[];
    scopes: { scopeType: string; scopeId: string; roleId: string }[];
  } | null,
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: authHarness.userWithRoles }),
}));

const manageScope = vi.hoisted(() => ({
  status: 'resolved' as 'resolved' | 'resolving' | 'unavailable',
  canManage: true,
}));

// Shell primitives mocked to passthroughs; presence/status/premium mocked to
// testids so we can assert the shell RENDERS them (the silent-provider-loss
// guard: presence UI must not be dropped by the extraction).
vi.mock('@/components/common/PageShell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/common/PageHeader', () => ({
  PageHeader: ({
    actions,
    breadcrumbs = [],
    omitTitle,
  }: {
    actions?: React.ReactNode;
    breadcrumbs?: Array<{ label: string; href: string }>;
    omitTitle?: boolean;
  }) => (
    <div data-testid="page-header-actions" data-omit-title={String(Boolean(omitTitle))}>
      <nav aria-label="Breadcrumb">
        {breadcrumbs.map(crumb => (
          <a key={crumb.href} href={crumb.href}>
            {crumb.label}
          </a>
        ))}
      </nav>
      {actions}
    </div>
  ),
}));
vi.mock('@/components/common/DetailHero', () => ({
  DetailHero: ({
    headerActions,
    primaryAction,
    parent,
    headingLevel,
  }: {
    headerActions?: React.ReactNode;
    primaryAction?: { label: string; onClick: () => void };
    parent?: { label: string; href: string };
    headingLevel?: number;
  }) => (
    <div data-testid="detail-hero" data-heading-level={headingLevel}>
      {parent && <a href={parent.href}>{parent.label}</a>}
      <div data-testid="detail-hero-header-actions">{headerActions}</div>
      {primaryAction && (
        <div data-testid="detail-hero-side-actions">
          <button type="button" onClick={primaryAction.onClick}>
            {primaryAction.label}
          </button>
        </div>
      )}
    </div>
  ),
}));
vi.mock('@/components/shows/ShowDateBlock', () => ({ ShowDateBlock: () => null }));
vi.mock('@/components/shows/overview/QuickInfoCards', () => ({ QuickInfoCards: () => null }));
vi.mock('@/components/shows/ShowStatusPill', () => ({
  ShowStatusPill: ({ clubId }: { clubId?: string }) => (
    <div data-testid="status-pill" data-club-id={clubId} />
  ),
}));
vi.mock('@/features/show-presence/ShowPresenceStack', () => ({
  ShowPresenceStack: () => <div data-testid="presence-stack" />,
}));
vi.mock('@/features/show-live-sync/LiveUpdateIndicator', () => ({
  LiveUpdateIndicator: () => <div data-testid="live-indicator" />,
}));
vi.mock('@/features/offline-readiness/OfflineReadyBadge', () => ({
  OfflineReadyBadge: ({ showId, note }: { showId: string; note?: string }) => (
    <div data-testid="offline-ready-badge" data-show-id={showId} data-note={note} />
  ),
}));
vi.mock('@/components/shows/ShowDetails/ShowSyncStatus', () => ({
  useSyncNote: () => ({ label: 'All changes saved', needsAttention: false }),
}));
const publishControl = vi.hoisted(() => ({
  value: {
    infoState: 'loading' as 'ready' | 'loading' | 'unavailable' | 'offline',
    hasPublishedPremium: false,
    landingUnpublished: false,
  },
}));
vi.mock('@/features/premium/usePremiumPublishControl', () => ({
  usePremiumPublishControl: () => publishControl.value,
}));
vi.mock('@/features/premium/PremiumDownloadCard', () => ({
  PremiumDownloadCard: ({
    canManageShow,
    showStaleBadge,
  }: {
    canManageShow: boolean;
    showStaleBadge?: boolean;
  }) => (
    <div
      data-testid="premium-download-card"
      data-can-manage={String(canManageShow)}
      data-show-stale-badge={String(showStaleBadge)}
    />
  ),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({
    status: manageScope.status,
    canManage: manageScope.canManage,
    canOperate: manageScope.canManage,
    hasOperationalStaffRole: true,
    clubId: 'club-1',
  }),
}));
vi.mock('@/components/panels/edit/ShowEditPanel', () => ({
  ShowEditPanel: ({
    open,
    onClose,
    onDelete,
    onSave,
    onAssignJudges,
    initialTab,
    initialFocus,
  }: {
    open: boolean;
    initialTab?: string;
    initialFocus?: string | null;
    onClose: () => void;
    onDelete?: { kind: string; targets: { id: string; name: string }[] };
    onSave?: (data: Record<string, unknown>) => Promise<void>;
    onAssignJudges?: () => void;
  }) =>
    open ? (
      <div
        data-testid="edit-panel-open"
        data-initial-tab={initialTab}
        data-initial-focus={initialFocus ?? ''}
      >
        <button type="button" data-testid="edit-panel-close" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          data-testid="edit-panel-save"
          onClick={() => {
            void onSave?.(saveHarness.payload ?? {}).catch(() => undefined);
          }}
        >
          Save
        </button>
        {onAssignJudges && (
          <button
            type="button"
            data-testid="edit-panel-assign-judges"
            onClick={() => {
              onClose();
              onAssignJudges();
            }}
          >
            Assign
          </button>
        )}
        {onDelete && (
          <span data-testid="edit-panel-delete-option">
            {onDelete.kind}:{onDelete.targets[0]?.id}:{onDelete.targets[0]?.name}
          </span>
        )}
      </div>
    ) : null,
}));
vi.mock('@/features/delete/DeleteObjectDialog', () => ({ DeleteObjectDialog: () => null }));
vi.mock('@/pages/secretary/ShowWorkbenchShowDeskPage', () => ({
  ShowWorkbenchShowDeskPage: () => <div data-testid="show-home-cockpit" />,
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (
    selector?: (s: { updateShow: typeof saveHarness.updateShow; shows: unknown[] }) => unknown
  ) => {
    // MYK9-1686: the landing nudge only exists for a show that uses the landing page.
    const state = {
      updateShow: saveHarness.updateShow,
      shows: [{ id: 'show-1' }],
    };
    return selector ? selector(state) : state;
  },
}));

function makeShow(): Show {
  return {
    id: 'show-1',
    name: 'Test Show',
    status: 'Upcoming',
    clubId: 'club-1',
    clubName: 'Bergen KC',
  } as Show;
}

function makeTabs(): ShowPageTabsProps {
  return {
    show: makeShow(),
    tabs: [],
    activeTab: 'overview',
    onTabChange: vi.fn(),
    canManageShow: true,
    isAuthenticated: true,
    hasUserEntries: false,
    judges: [],
    classes: [],
    trials: [],
    trialStats: {},
  };
}

function shellProps(overrides: Partial<ShowManagementShellProps>): ShowManagementShellProps {
  return {
    show: makeShow(),
    showId: 'show-1',
    catalogEntryCount: 0,
    canonicalShowHref: '/shows/show-1',
    activeManagementSection: undefined,
    tabs: makeTabs(),
    sectionTabs: buildShowManagementTabDefs(),
    ...overrides,
  };
}

function renderShell(
  overrides: Partial<ShowManagementShellProps> = {},
  initialRoute: string | string[] = '/shows/show-1',
  extra?: React.ReactNode
) {
  const props = shellProps(overrides);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const renderTree = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={Array.isArray(initialRoute) ? initialRoute : [initialRoute]}>
        {extra}
        <Routes>
          <Route path="/shows/:id" element={<ShowManagementShell {...props} />}>
            <Route index element={<div data-testid="outlet-child">section</div>} />
            <Route path="entries" element={<div data-testid="outlet-child">entries</div>} />
            <Route path="results" element={<div data-testid="outlet-child">results</div>} />
            <Route path="reports" element={<div data-testid="outlet-child">reports</div>} />
            <Route path="about" element={<div data-testid="outlet-child">about</div>} />
            <Route
              path="classes/:trialId"
              element={<div data-testid="outlet-child">class management</div>}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(renderTree());
  return { ...view, props, rerenderShell: () => view.rerender(renderTree()) };
}

beforeEach(() => {
  manageScope.status = 'resolved';
  manageScope.canManage = true;
});

/**
 * Navigate WITHIN the mounted router, the way an in-app edit link does.
 * Re-rendering a fresh MemoryRouter would remount the shell and let a mount-time
 * param read pass a test the real app fails.
 */
function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <span data-testid="probe-url">{`${location.pathname}${location.search}`}</span>
      <span data-testid="probe-hash">{location.hash}</span>
    </>
  );
}

function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid="go-back" onClick={() => navigate(-1)}>
      back
    </button>
  );
}

function InPageNavigator({ to, testId = 'in-page-nav' }: { to: string; testId?: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid={testId} onClick={() => navigate(to)}>
      go
    </button>
  );
}

describe('ShowManagementShell', () => {
  it('mounts the presence UI (guards against silent provider/child loss)', () => {
    renderShell();
    expect(screen.getByTestId('presence-stack')).toBeInTheDocument();
    expect(screen.getByTestId('live-indicator')).toBeInTheDocument();
    expect(screen.getByTestId('status-pill')).toBeInTheDocument();
  });

  // Codex P2 on MYK9-957: these lived in the deleted Show Day compact context.
  // The badge's "Save now" is the only on-page way to hydrate a device before
  // it goes offline, so the home must carry it.
  it('mounts offline readiness and the sync status on the show home', () => {
    renderShell();
    expect(screen.getByTestId('offline-ready-badge')).toHaveAttribute('data-show-id', 'show-1');
    // The sync status is folded into the one device line, not a second chip.
    expect(screen.getByTestId('offline-ready-badge')).toHaveAttribute(
      'data-note',
      'All changes saved'
    );
  });

  // MYK9-3656 (owner, 2026-12-27) reverses MYK9-928 and MYK9-736 for this one action: a new
  // secretary could not find the editor behind the menu.
  it('opens the edit panel from the one Edit show button in the header', () => {
    renderShell();
    expect(screen.queryByTestId('edit-panel-open')).toBeNull();

    const header = screen.getByRole('heading', { level: 1 }).closest('div[class*="sticky"]');
    const button = screen.getByRole('button', { name: 'Edit show' });
    expect(header).toContainElement(button);
    fireEvent.click(button);

    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });

  it('gives the status control the host club required for publishing', () => {
    renderShell();
    expect(screen.getByTestId('status-pill')).toHaveAttribute('data-club-id', 'club-1');
  });

  // MYK9-957: Setup and Show Day folded into the Overview; MYK9-2693: Results reads Finish.
  it('renders exactly six tabs, in the decided order', () => {
    renderShell();
    expect(
      screen.getAllByRole('tab').map(tab => tab.textContent?.replace(/(\d+\+?|\?)$/, '').trim())
    ).toEqual(['Show Desk', 'Needs Attention', 'Entry Forms', 'Finish', 'Reports', 'Details']);
  });

  it('carries NO standalone page links above the tabs — the tabs are the only row', () => {
    // MYK9-630 phase 2: the five-link row (Show Desk, Entry Management,
    // Reports, Results, Submit Results) and the narrow <select> that mirrored
    // it are deleted, because every one of those pages IS a tab now. This is
    // the "difficult to tell if they are tabs or links or buttons" complaint.
    renderShell();
    expect(screen.queryByTestId('canonical-show-management-nav')).toBeNull();
    expect(screen.queryByRole('combobox', { name: /show management section/i })).toBeNull();
    for (const label of ['Show Desk', 'Entry Management', 'Reports', 'Finish', 'Submit Results']) {
      expect(screen.queryByRole('link', { name: label })).toBeNull();
    }
  });

  it("navigates to a tab's own page when that tab is selected", () => {
    renderShell({}, '/shows/show-1', <LocationProbe />);
    fireEvent.click(screen.getByRole('tab', { name: /^Finish/ }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1/results');
  });

  it.each([
    [
      'Show Desk to Entry Forms',
      '/shows/show-1?focus=class-t4&pick=class-t4&day=2026-11-14',
      'Entry Forms',
      '/shows/show-1/entries?class=class-t4',
    ],
    [
      'Entry Forms to Show Desk',
      '/shows/show-1/entries?class=class-t4',
      'Show Desk',
      '/shows/show-1?focus=class-t4&pick=class-t4',
    ],
  ])('carries a non-first class across tabs: %s', (_name, from, tab, expected) => {
    const section = new URL(from, 'http://x').pathname.split('/')[3];
    renderShell({ activeManagementSection: section }, from, <LocationProbe />);
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${tab}`) }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent(expected);
  });

  // MYK9-3687: Show Desk writes `focus` for a default class too; only `pick` is the secretary's.
  it.each([
    ['a default focus', '/shows/show-1?focus=class-t4&anchor=class-t4'],
    ['a pick the focus has moved off', '/shows/show-1?focus=class-t4&pick=class-t9'],
  ])('does not filter Entry Forms to %s', (_name, from) => {
    renderShell({}, from, <LocationProbe />);
    fireEvent.click(screen.getByRole('tab', { name: /^Entry Forms/ }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent(/^\/shows\/show-1\/entries$/);
  });

  // MYK9-2693: Finish lists no classes, so a class never rides into it.
  it('carries no class into Finish', () => {
    renderShell({}, '/shows/show-1?focus=class-t4&pick=class-t4', <LocationProbe />);
    fireEvent.click(screen.getByRole('tab', { name: /^Finish/ }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent(/^\/shows\/show-1\/results$/);
  });

  it('carries nothing when no single class is selected, or into a tab with no class', () => {
    renderShell(
      { activeManagementSection: 'entries' },
      '/shows/show-1/entries?class=a,b',
      <LocationProbe />
    );
    fireEvent.click(screen.getByRole('tab', { name: /^Finish/ }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent(/^\/shows\/show-1\/results$/);
    fireEvent.click(screen.getByRole('tab', { name: /^Reports/ }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent(/^\/shows\/show-1\/reports$/);
  });

  it('replaces history on a tab change, so Back leaves the show instead of stepping through tabs', () => {
    renderShell(
      {},
      ['/shows', '/shows/show-1'],
      <>
        <LocationProbe />
        <BackButton />
      </>
    );
    fireEvent.click(screen.getByRole('tab', { name: /^Finish/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^Entry Forms/ }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1/entries');

    fireEvent.click(screen.getByTestId('go-back'));

    // Two tab changes, one Back: the page before the show, not Finish.
    expect(screen.getByTestId('probe-url')).toHaveTextContent(/^\/shows$/);
  });

  it('names the host club in the header, read and not linked', () => {
    renderShell();
    // Read, not linked: a link needs a 44px target (docs/INTENT.md), which one line cannot hold.
    expect(screen.getByText('Bergen KC')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Bergen KC' })).toBeNull();
  });

  // MYK9-3247 (owner, 2026-12-21): no breadcrumb row on the workbench, so the tab strip keeps one
  // height on every tab; the show header owns the only h1.
  it.each([undefined, 'attention', 'entries', 'results', 'reports', 'about', 'classes'])(
    'renders no breadcrumb row and one h1 on section %s',
    section => {
      renderShell({ activeManagementSection: section });
      expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
      expect(screen.queryByTestId('page-header-actions')).toBeNull();
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    }
  );

  it('leads out of the show from the header chevron below md', () => {
    renderShell();
    const back = screen.getByRole('link', { name: /back/i });
    expect(back).toHaveAttribute('href', '/shows');
    expect(back.className).toContain('md:hidden');
    expect(back.className).not.toMatch(/(^|\s)sm:hidden/);
  });

  it('lights Show Desk on the retired Class Management URL, which redirects into the home', () => {
    renderShell({ activeManagementSection: 'classes' }, '/shows/show-1/classes/trial-1');
    expect(screen.getByRole('tab', { name: /^Show Desk/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('carries no count on Entry Forms: it counted entries while the list shows forms (MYK9-3247)', () => {
    renderShell();
    const tab = screen.getByRole('tab', { name: /^Entry Forms/ });
    expect(tab.textContent).not.toContain('517');
    expect(tab.textContent?.replace(/\D/g, '')).toBe('');
  });

  it('keeps Entry Forms available without a separate armband search', () => {
    renderShell();
    expect(screen.queryByRole('combobox', { name: 'Armband lookup' })).toBeNull();
    expect(screen.getByRole('tab', { name: /^Entry Forms/ })).toBeInTheDocument();
  });

  it('structurally unmounts management UI until the management scope resolves', () => {
    manageScope.status = 'resolving';
    manageScope.canManage = false;

    renderShell();

    expect(screen.getByRole('status', { name: /loading content/i })).toBeInTheDocument();
    expect(screen.queryByTestId('detail-hero')).toBeNull();
  });

  it('surfaces a retryable degraded state when management scope is unavailable', () => {
    manageScope.status = 'unavailable';
    manageScope.canManage = false;

    renderShell();

    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't verify show access.");
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByTestId('detail-hero')).toBeNull();
  });

  it('structurally unmounts Show Desk management UI in the unresolved window', () => {
    manageScope.status = 'resolving';
    manageScope.canManage = false;

    renderShell({ activeManagementSection: 'show-day' }, '/shows/show-1/show-day');

    expect(screen.queryByTestId('show-desk-compact-context')).toBeNull();
    expect(screen.queryByTestId('detail-hero')).toBeNull();
  });

  it('does not flash cached management content across scope transitions', () => {
    const view = renderShell();

    manageScope.status = 'resolving';
    view.rerenderShell();
    expect(screen.getByRole('status', { name: /loading content/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();

    manageScope.status = 'resolved';
    manageScope.canManage = false;
    view.rerenderShell();
    expect(screen.queryByRole('tab')).toBeNull();

    manageScope.canManage = true;
    view.rerenderShell();
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
  });

  // MYK9-1683: the publish cards' one home is About; the shell no longer mounts any of them.
  it('mounts no publishing cards of its own, on any tab', () => {
    renderShell();
    expect(document.getElementById('setup-publish')).toBeNull();
    expect(screen.queryByTestId('premium-download-card')).toBeNull();
    expect(document.getElementById('setup-publish-landing')).toBeNull();
  });

  it.each(['setup-publish', 'setup-publish-premium', 'setup-publish-landing'])(
    'replaces a #%s link with the Details tab, keeping the anchor',
    anchor => {
      renderShell({}, `/shows/show-1#${anchor}`, <LocationProbe />);
      expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1/about');
      expect(screen.getByTestId('probe-hash')).toHaveTextContent(`#${anchor}`);
    }
  );

  // A Needs-attention chip appends `?returnTo=` after its bare `#anchor`, so the router reads the
  // whole tail as the hash. It still means the premium card.
  it('replaces a #anchor?returnTo= cockpit link with the Details tab on that card', () => {
    renderShell(
      {},
      '/shows/show-1#setup-publish-premium?returnTo=%2Fshows%2Fshow-1',
      <LocationProbe />
    );
    expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1/about');
    expect(screen.getByTestId('probe-hash')).toHaveTextContent(/^#setup-publish-premium$/);
  });

  it('opens About on the premium card from the status-line nudge, replacing history', () => {
    publishControl.value = {
      infoState: 'ready',
      hasPublishedPremium: false,
      landingUnpublished: false,
    };
    renderShell({}, '/shows/show-1', <LocationProbe />);
    fireEvent.click(screen.getByRole('button', { name: 'premium list not posted' }));
    expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1/about');
    expect(screen.getByTestId('probe-hash')).toHaveTextContent('#setup-publish-premium');
  });

  it('opens About on the premium card (where Publish landing page lives) when only the landing page is unpublished', () => {
    publishControl.value = {
      infoState: 'ready',
      hasPublishedPremium: true,
      landingUnpublished: true,
    };
    renderShell({}, '/shows/show-1', <LocationProbe />);
    fireEvent.click(screen.getByRole('button', { name: 'landing page not yet published' }));
    expect(screen.getByTestId('probe-hash')).toHaveTextContent('#setup-publish-premium');
  });

  it('shows the Details tab last and renders its route through the outlet', () => {
    renderShell({ activeManagementSection: 'about' }, '/shows/show-1/about');
    expect(screen.getByTestId('outlet-child')).toHaveTextContent('about');
    expect(screen.getByRole('tab', { name: /^Details/ })).toHaveAttribute('aria-selected', 'true');
  });

  // MYK9-955: the manager Overview is the secretary's home -- the Show Day
  // cockpit plus About this show, not the exhibitor's Overview tab.
  it('renders the show home at /shows/:id — Overview is a tab, not a redirect', async () => {
    renderShell();
    expect(await screen.findByTestId('show-home-cockpit')).toBeInTheDocument();
  });

  it('renders the tab page in the Outlet on every other tab', () => {
    renderShell({ activeManagementSection: 'entries' }, '/shows/show-1/entries');
    expect(screen.getByTestId('outlet-child')).toBeInTheDocument();
    expect(screen.queryByTestId('show-home-cockpit')).toBeNull();
  });

  it('swaps the full hero for a one-line header on every tab but Overview, with the same controls and the one h1', () => {
    renderShell({ activeManagementSection: 'entries' }, '/shows/show-1/entries');
    expect(screen.queryByTestId('detail-hero')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Test Show' })).toBeInTheDocument();
    // Offline readiness and the status pill must not be lost with the hero.
    expect(screen.getByTestId('offline-ready-badge')).toBeInTheDocument();
    // The sync status is folded into the one device line, not a second chip.
    expect(screen.getByTestId('offline-ready-badge')).toHaveAttribute(
      'data-note',
      'All changes saved'
    );
    expect(screen.getByTestId('status-pill')).toBeInTheDocument();
    // The host club is read, not linked: a link would need a 44px target (docs/INTENT.md).
    expect(screen.getByText('Bergen KC')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Bergen KC' })).toBeNull();
  });

  it('carries a one-line header with no chevron and no details panel', () => {
    renderShell();
    expect(screen.queryByTestId('detail-hero')).toBeNull();
    expect(screen.queryByRole('button', { name: /show details/i })).toBeNull();
    expect(document.getElementById('show-details-panel')).toBeNull();
  });

  it('pins the compact header and the tab strip, and publishes their height for the page below', () => {
    renderShell({ activeManagementSection: 'entries' }, '/shows/show-1/entries');
    const header = screen.getByRole('heading', { level: 1 }).closest('div[class*="sticky"]');
    expect(header?.className).toContain(SHOW_HEADER_CLASS);
    const strip = screen.getByRole('tab', { name: /^Entry Forms/ }).closest('div[class*="sticky"]');
    expect(strip?.className).toContain(SHOW_TAB_STRIP_CLASS);
    // The page below reads the measured height, so it sits under the header however it wraps.
    expect(document.documentElement.style.getPropertyValue(SHOW_HEADER_HEIGHT_VAR)).not.toBe('');
  });

  it('pins the header and the tab strip on Overview too', () => {
    renderShell();
    expect(
      screen.getByRole('tab', { name: /^Show Desk/ }).closest('div[class*="sticky"]')
    ).not.toBeNull();
    expect(document.documentElement.style.getPropertyValue(SHOW_HEADER_HEIGHT_VAR)).not.toBe('');
  });

  it('no longer carries its own overflow menu', () => {
    // MYK9-630: the `...` menu is deleted. Its five items moved -- editing to
    // the header Actions menu ("Edit show", MYK9-736, MYK9-928), Copy link and
    // Preview to the Overview landing card, Delete into the Show Edit panel.
    renderShell();
    expect(screen.queryByRole('button', { name: /more show actions/i })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /preview as exhibitor/i })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /^delete$/i })).toBeNull();
  });

  it('opens the edit panel when the header Actions link lands with ?edit=true', () => {
    // An in-app edit link can target the page the secretary is already on, so
    // the shell never remounts and a mount-time read of the param cannot see it.
    renderShell({}, '/shows/show-1', <InPageNavigator to="/shows/show-1?edit=true" />);
    expect(screen.queryByTestId('edit-panel-open')).toBeNull();
    fireEvent.click(screen.getByTestId('in-page-nav'));
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });

  it("opens the edit panel on the tab a later in-app link names (About's Venue, rules & features link)", () => {
    renderShell({}, '/shows/show-1', <InPageNavigator to="?edit=true&editTab=venue" />);
    fireEvent.click(screen.getByTestId('in-page-nav'));
    expect(screen.getByTestId('edit-panel-open')).toHaveAttribute('data-initial-tab', 'venue');
  });

  it('asks the panel for the entry dates after an earlier link opened another tab (MYK9-2837)', () => {
    renderShell(
      {},
      '/shows/show-1',
      <>
        <InPageNavigator to="?edit=true&editTab=premium&editFocus=own-premium" />
        <InPageNavigator to="?edit=true&editFocus=entry-dates" testId="second-link" />
      </>
    );
    fireEvent.click(screen.getByTestId('in-page-nav'));
    fireEvent.click(screen.getByTestId('edit-panel-close'));
    fireEvent.click(screen.getByTestId('second-link'));
    const panel = screen.getByTestId('edit-panel-open');
    expect(panel).toHaveAttribute('data-initial-tab', 'basic');
    expect(panel).toHaveAttribute('data-initial-focus', 'entry-dates');
  });

  it('opens a later link that names no tab on Basic Info', () => {
    renderShell({}, '/shows/show-1', <InPageNavigator to="?edit=true" />);
    fireEvent.click(screen.getByTestId('in-page-nav'));
    expect(screen.getByTestId('edit-panel-open')).toHaveAttribute('data-initial-tab', 'basic');
  });

  it('opens the edit panel ON the section the secretary is working in, and leaves them there', () => {
    // The edit link is search-only and the shell strips the param, so the URL
    // is unchanged either side of opening and closing the panel.
    renderShell(
      { activeManagementSection: 'entries' },
      '/shows/show-1/entries',
      <>
        <InPageNavigator to="?edit=true" />
        <LocationProbe />
      </>
    );

    expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1/entries');
    fireEvent.click(screen.getByTestId('in-page-nav'));
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('edit-panel-close'));
    expect(screen.queryByTestId('edit-panel-open')).toBeNull();
    expect(screen.getByTestId('probe-url').textContent).toBe('/shows/show-1/entries');
  });

  it('hands the edit panel the delete option, the only home Delete show has', () => {
    // Delete lives in the edit panel's footer, so the panel MUST be given the
    // item to delete or the verb has no home at all.
    renderShell({}, '/shows/show-1', <InPageNavigator to="/shows/show-1?edit=true" />);
    fireEvent.click(screen.getByTestId('in-page-nav'));
    expect(screen.getByTestId('edit-panel-delete-option')).toHaveTextContent(
      'show:show-1:Test Show'
    );
  });

  it.each([
    [
      'a club admin of the show club',
      { roles: [], scopes: [{ scopeType: 'club', scopeId: 'club-1', roleId: 'club_admin' }] },
      true,
    ],
    [
      'a secretary of the show club',
      { roles: [], scopes: [{ scopeType: 'club', scopeId: 'club-1', roleId: 'secretary' }] },
      true,
    ],
    [
      'a secretary appointed to this show only',
      { roles: [], scopes: [{ scopeType: 'show', scopeId: 'show-1', roleId: 'secretary' }] },
      false,
    ],
    [
      'a club admin of another club',
      { roles: [], scopes: [{ scopeType: 'club', scopeId: 'club-2', roleId: 'club_admin' }] },
      false,
    ],
    ['a viewer with no grants', { roles: ['exhibitor'], scopes: [] }, false],
  ])('offers Delete show to %s: %s', (_label, user, offered) => {
    authHarness.userWithRoles = user;
    try {
      renderShell({}, '/shows/show-1?edit=true');
      // Positive control: the panel opened, so absence is the gate's.
      expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
      expect(screen.queryByTestId('edit-panel-delete-option') !== null).toBe(offered);
    } finally {
      authHarness.userWithRoles = { roles: ['site_admin'], scopes: [] };
    }
  });

  it('still honours a cold ?edit=true deep link', () => {
    // The in-page case above must not cost the original one. Both read the same
    // router params now, which is also why this is assertable at all -- seeded
    // from `window.location.search`, it would only measure the runner's own URL.
    renderShell({}, '/shows/show-1?edit=true');
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });
});

describe('Save & Publish keeps the show edits when publication cannot start', () => {
  it('persists the form changes even when the publish reservation fails', async () => {
    saveHarness.updateShow.mockReset().mockResolvedValue({ ...makeShow(), name: 'Renamed Show' });
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    saveHarness.facts.mockReset().mockResolvedValue(generatedPremium());
    saveHarness.judgesSynced.mockReset().mockResolvedValue([]);
    saveHarness.showSynced.mockReset().mockResolvedValue(undefined);
    // Reservation fails (e.g. the RPC is not deployed yet), so the operation
    // rejects before it would ever call createPremium.
    saveHarness.runPublish.mockReset().mockRejectedValue(new Error('function not found'));
    saveHarness.payload = {
      name: 'Renamed Show',
      assignedJudges: [],
      publishExperience: true,
      generatedPremium: generatedPremium(),
    };

    renderShell({}, '/shows/show-1?edit=true');
    fireEvent.click(await screen.findByTestId('edit-panel-save'));

    await waitFor(() =>
      expect(saveHarness.updateShow).toHaveBeenCalledWith(
        'show-1',
        expect.objectContaining({ name: 'Renamed Show' })
      )
    );
    // Publication did not complete, so the panel stays open with its error.
    expect(saveHarness.runPublish).toHaveBeenCalled();
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });

  it('saves an organization change but never publishes a premium built for the old one (MYK9-2213)', async () => {
    saveHarness.updateShow.mockReset().mockResolvedValue({ ...makeShow(), organization: 'UKC' });
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    saveHarness.facts.mockReset().mockResolvedValue(generatedPremium());
    saveHarness.judgesSynced.mockReset().mockResolvedValue([]);
    saveHarness.showSynced.mockReset().mockResolvedValue(undefined);
    saveHarness.runPublish.mockReset().mockResolvedValue(undefined);
    saveHarness.payload = {
      organization: 'UKC',
      assignedJudges: [],
      publishExperience: true,
      generatedPremium: { ...generatedPremium(), org: 'AKC' },
    };

    renderShell({}, '/shows/show-1?edit=true');
    fireEvent.click(await screen.findByTestId('edit-panel-save'));

    await waitFor(() =>
      expect(saveHarness.updateShow).toHaveBeenCalledWith(
        'show-1',
        expect.objectContaining({ organization: 'UKC' })
      )
    );
    expect(saveHarness.runPublish).not.toHaveBeenCalled();
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });
});

// MYK9-772: the Edit Show save hands the judges over as a DIFFERENCE between
// the list the page loaded and the list the form saved (saveShowJudgeChanges,
// tested in judges/reads.test.ts), never as a list to replace — an unreadable
// list loaded as [] used to delete every real judge on save.
describe('Edit Show saves judges as a change from the loaded list', () => {
  const judge = (judgeId: string) => ({ judgeId, judgeName: judgeId });

  async function saveWith(loaded: unknown[], saved: unknown[]) {
    saveHarness.updateShow.mockReset().mockResolvedValue({ ...makeShow(), name: 'Renamed Show' });
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    saveHarness.runPublish.mockReset();
    saveHarness.payload = { name: 'Renamed Show', assignedJudges: saved };
    renderShell(
      { show: { ...makeShow(), assignedJudges: loaded } as unknown as Show },
      '/shows/show-1?edit=true'
    );
    fireEvent.click(await screen.findByTestId('edit-panel-save'));
    await waitFor(() => expect(saveHarness.updateShow).toHaveBeenCalled());
  }

  it('passes the loaded list and the saved list, not just the saved one', async () => {
    await saveWith([judge('j1'), judge('j2')], [judge('j1'), judge('j3')]);
    await waitFor(() =>
      expect(saveHarness.persistJudges).toHaveBeenCalledWith(
        'show-1',
        [judge('j1'), judge('j2')],
        [judge('j1'), judge('j3')]
      )
    );
  });

  it("takes the server's current show row before the save is written (MYK9-2361)", async () => {
    const order: string[] = [];
    saveHarness.refresh.mockReset().mockImplementation(async () => {
      order.push('refresh');
    });
    await saveWith([], []);
    expect(saveHarness.refresh).toHaveBeenCalledWith('show-1');
    expect(saveHarness.refresh.mock.invocationCallOrder[0]).toBeLessThan(
      saveHarness.updateShow.mock.invocationCallOrder[0] ?? 0
    );
    expect(order).toEqual(['refresh']);
  });

  it('re-reads the premium checklist affiliations once the judge list is saved (MYK9-2292)', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    try {
      await saveWith([judge('j1')], [judge('j2')]);
      await waitFor(() =>
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['premiumJudgeAffiliations'] })
      );
    } finally {
      invalidate.mockRestore();
    }
  });

  it('passes an unreadable (empty) loaded list through as empty, so nothing can be removed', async () => {
    await saveWith([], [judge('j3')]);
    await waitFor(() =>
      expect(saveHarness.persistJudges).toHaveBeenCalledWith('show-1', [], [judge('j3')])
    );
  });
});

// MYK9-2244: a publish from Edit show prints the server's CURRENT facts (the facts-only
// generate-premium call), with only the editor's own copy laid over them.
describe('Save & Publish prints the server facts with the editor copy (MYK9-2244)', () => {
  const serverTrial = {
    name: 'Saturday',
    date: '2026-05-01',
    startTime: '08:00',
    eventNumber: '2026123456',
    type: 'Scent Work',
    judges: [{ name: 'Pat Judge', residence: 'Austin, TX', classes: ['Novice Container A'] }],
    classes: [{ element: 'Container', level: 'Novice', section: 'A' }],
  };

  async function publishWith(editorPremium: ReturnType<typeof generatedPremium>) {
    saveHarness.updateShow.mockReset().mockResolvedValue(makeShow());
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    const serverFacts = generatedPremium();
    serverFacts.trials = [serverTrial];
    serverFacts.secretary = {
      name: 'Jane Smith',
      email: 'jane@test.com',
      phone: null,
      mailingAddress: null,
    };
    saveHarness.facts.mockReset().mockResolvedValue(serverFacts);
    saveHarness.judgesSynced.mockReset().mockResolvedValue([]);
    saveHarness.showSynced.mockReset().mockResolvedValue(undefined);
    let published: ReturnType<typeof generatedPremium> | undefined;
    saveHarness.runPublish
      .mockReset()
      .mockImplementation(async (op: { createPremium: () => Promise<typeof published> }) => {
        published = await op.createPremium();
      });
    saveHarness.payload = {
      assignedJudges: [],
      publishExperience: true,
      generatedPremium: editorPremium,
    };
    renderShell({}, '/shows/show-1?edit=true');
    fireEvent.click(await screen.findByTestId('edit-panel-save'));
    await waitFor(() => expect(published).toBeDefined());
    return published as ReturnType<typeof generatedPremium>;
  }

  it('takes the judges, event number and secretary from the server and keeps the editor narrative', async () => {
    const editor = generatedPremium();
    editor.narratives = { showHours: 'Doors at 6:30.', trialInformation: 'Edited by hand.' };
    editor.supplemental = { ...editor.supplemental, hospitalityNotes: 'Coffee at the gate.' };
    // A stale form-built draft: wrong limit, the whole roster on the trial.
    editor.show = { ...editor.show, maxTotalEntries: 10 };
    editor.trials = [
      {
        ...serverTrial,
        eventNumber: null,
        judges: [{ name: 'Everyone', residence: null, classes: [] }],
      },
    ];

    const published = await publishWith(editor);

    expect(saveHarness.facts).toHaveBeenCalledWith('show-1');
    expect(published.trials).toEqual([serverTrial]);
    expect(published.secretary).toMatchObject({ name: 'Jane Smith' });
    expect(published.narratives).toEqual({
      showHours: 'Doors at 6:30.',
      trialInformation: 'Edited by hand.',
    });
    expect(published.supplemental.hospitalityNotes).toBe('Coffee at the gate.');
  });

  it('does not publish when the current facts cannot be read', async () => {
    saveHarness.updateShow.mockReset().mockResolvedValue(makeShow());
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    saveHarness.facts.mockReset().mockRejectedValue(new Error('boom'));
    saveHarness.judgesSynced.mockReset().mockResolvedValue([]);
    saveHarness.showSynced.mockReset().mockResolvedValue(undefined);
    saveHarness.runPublish
      .mockReset()
      .mockImplementation(async (op: { createPremium: () => Promise<unknown> }) => {
        await op.createPremium();
      });
    saveHarness.payload = {
      assignedJudges: [],
      publishExperience: true,
      generatedPremium: generatedPremium(),
    };

    renderShell({}, '/shows/show-1?edit=true');
    fireEvent.click(await screen.findByTestId('edit-panel-save'));

    await waitFor(() => expect(saveHarness.facts).toHaveBeenCalled());
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });

  it('does not read or publish server facts while the show edit has not synced', async () => {
    saveHarness.updateShow.mockReset().mockResolvedValue(makeShow());
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    saveHarness.facts.mockReset().mockResolvedValue(generatedPremium());
    saveHarness.judgesSynced.mockReset().mockResolvedValue([]);
    saveHarness.showSynced.mockReset().mockRejectedValue(new Error('not synced'));
    saveHarness.runPublish
      .mockReset()
      .mockImplementation(async (op: { createPremium: () => Promise<unknown> }) => {
        await op.createPremium();
      });
    saveHarness.payload = {
      assignedJudges: [],
      publishExperience: true,
      generatedPremium: generatedPremium(),
    };

    renderShell({}, '/shows/show-1?edit=true');
    fireEvent.click(await screen.findByTestId('edit-panel-save'));

    await waitFor(() => expect(saveHarness.showSynced).toHaveBeenCalledWith('show-1'));
    expect(saveHarness.facts).not.toHaveBeenCalled();
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });

  it('refuses to print narratives written for another organization under the new one', async () => {
    saveHarness.updateShow.mockReset().mockResolvedValue(makeShow());
    saveHarness.persistJudges.mockReset().mockResolvedValue(undefined);
    saveHarness.facts.mockReset().mockResolvedValue({ ...generatedPremium(), org: 'UKC' });
    saveHarness.judgesSynced.mockReset().mockResolvedValue([]);
    saveHarness.showSynced.mockReset().mockResolvedValue(undefined);
    let published: unknown;
    saveHarness.runPublish
      .mockReset()
      .mockImplementation(async (op: { createPremium: () => Promise<unknown> }) => {
        published = await op.createPremium();
      });
    saveHarness.payload = {
      assignedJudges: [],
      publishExperience: true,
      generatedPremium: { ...generatedPremium(), org: 'AKC' },
    };

    renderShell({}, '/shows/show-1?edit=true');
    fireEvent.click(await screen.findByTestId('edit-panel-save'));

    await waitFor(() => expect(saveHarness.facts).toHaveBeenCalled());
    expect(published).toBeUndefined();
    expect(screen.getByTestId('edit-panel-open')).toBeInTheDocument();
  });
});

describe('Edit show: Assign judges to classes (MYK9-3661)', () => {
  /** The Show Desk writing its `focus` from the address it last rendered, once, over the move. */
  function StaleFocusWrite() {
    const location = useLocation();
    const navigate = useNavigate();
    const done = useRef(false);
    useEffect(() => {
      if (done.current || !location.search.includes('select=classes')) return;
      done.current = true;
      navigate('/shows/show-1?focus=class-1', { replace: true });
    }, [location.search, navigate]);
    return null;
  }

  it('reaches Select classes even when a late Show Desk write drops it', async () => {
    renderShell(
      {},
      '/shows/show-1?edit=true&editTab=judges',
      <>
        <LocationProbe />
        <StaleFocusWrite />
      </>
    );

    fireEvent.click(await screen.findByTestId('edit-panel-assign-judges'));

    await waitFor(() =>
      expect(screen.getByTestId('probe-url')).toHaveTextContent('/shows/show-1?select=classes')
    );
    expect(screen.queryByTestId('edit-panel-open')).not.toBeInTheDocument();
    // MYK9-3698: and the judge list is asked into view.
    expect(requestJudgeListScroll).toHaveBeenCalled();
  });

  it('moves a secretary already selecting classes by trial into the judge view', async () => {
    renderShell({}, '/shows/show-1?select=classes&edit=true&editTab=judges', <LocationProbe />);

    fireEvent.click(await screen.findByTestId('edit-panel-assign-judges'));

    await waitFor(() => expect(screen.getByTestId('probe-url')).toHaveTextContent('group=judge'));
  });
});
