import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { buttonVariants } from '@/components/ui/button';
import AppHeader from './AppHeader';
import { usePageEditAction, usePageEditTargetStore } from '@/features/actions/pageEditTarget';
import { generatedPremium } from '@/features/premium/__tests__/fixtures/generatedPremium';
import { usePremiumPublishStore } from '@/features/premium/useGenerateAndPublishPremium';
import { resetPremiumPublishCoordinatorForTests } from '@/features/premium/premiumPublishCoordinator';
import { ADD_ENTRY_NO_SHOW_REASON } from '@/features/actions/createActions';
import { useShowStore } from '@/store/showStore';
import { launcherRowLabels } from '@/test/utils/actionsLauncher';

const viewer = vi.hoisted(() => ({
  canManage: true,
  canOperate: true,
  isStaff: true,
  // An exhibitor: holds dog:create and nothing else.
  dogCreateOnly: false,
}));
const notificationsMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'user-1', email: 'secretary@myk9t.com' },
    hasRole: () => viewer.isStaff,
    hasPermission: (permission: string) =>
      viewer.isStaff || (viewer.dogCreateOnly && permission === 'dog:create'),
    userWithRoles: null,
  }),
}));

vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({
    status: 'resolved',
    canManage: viewer.canManage,
    canOperate: viewer.canOperate,
    hasOperationalStaffRole: viewer.isStaff,
    clubId: 'club-1',
  }),
}));

vi.mock('@/hooks/useProfileForm', () => ({
  useCurrentUserPerson: () => ({ data: { profileImage: null } }),
}));

vi.mock('./useAppShellMobileNav', () => ({
  useAppShellMobileNav: () => ({ isMobileNavOpen: false, openMobileNav: vi.fn() }),
}));

vi.mock('@/store/cartStore', () => ({
  useCartItemCount: () => 0,
  useCartStore: (selector: (s: { cart: unknown }) => unknown) => selector({ cart: null }),
}));

vi.mock('@/hooks/queries/useActiveCartItemCount', () => ({
  useActiveCartItemCount: () => 0,
}));

vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: null }),
}));

vi.mock('@/store/useAskQPanelStore', () => ({
  useAskQPanelStore: () => ({ toggle: vi.fn() }),
}));

vi.mock('@/hooks/useKeyboardShortcuts', () => ({
  useKeyboardShortcuts: vi.fn(),
  getShortcutDisplays: () => [],
}));

vi.mock('@/components/notifications/NotificationBell', () => ({
  NotificationBell: () => <button type="button">Notifications</button>,
}));

// The REAL launcher renders (MYK9-2754: the Actions button opens it); only its record search,
// which reads the dog, people, show and club replicas, is stubbed.
vi.mock('@/components/common/useCommandPaletteData', () => ({
  useCommandPaletteData: () => [],
}));

vi.mock('@/components/common/KeyboardShortcutsOverlay', () => ({
  KeyboardShortcutsOverlay: () => null,
}));

vi.mock('@/components/layout/AccountMenuContent', () => ({
  AccountMenuContent: () => null,
}));

// The premium flow's two edges, so the REAL `useGenerateAndPublishPremium` runs
// and the test measures the binding rather than a stub of it.
const premiumEdges = vi.hoisted(() => ({
  generate: vi.fn(async () => generatedPremium()),
  publishExperience: vi.fn(async () => undefined),
  runPremiumPublishOperation: vi.fn(
    async (operation: { createPremium: () => Promise<unknown> }) => {
      await operation.createPremium();
      return undefined;
    }
  ),
  // The publish read the Premium List card renders from. The menu item now
  // reads the SAME one, so these fixtures drive both.
  publishInfo: {
    publishedLocator: null as string | null,
    publishedAt: null as string | null,
    updatedAt: null as string | null,
    experienceIsPublished: true as boolean | null,
  },
  publishFetchStatus: 'idle' as 'idle' | 'fetching' | 'paused',
}));

vi.mock('@/features/premium/useGeneratePremium', () => ({
  useGeneratePremium: () => ({
    generate: premiumEdges.generate,
    isLoading: false,
    error: null,
    reset: vi.fn(),
  }),
}));

vi.mock('@/features/experience/publishExperience', () => ({
  publishExperience: premiumEdges.publishExperience,
}));

vi.mock('@/features/premium/premiumPublishCoordinator', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/premium/premiumPublishCoordinator')
  >('@/features/premium/premiumPublishCoordinator');
  return {
    ...actual,
    runPremiumPublishOperation: premiumEdges.runPremiumPublishOperation,
  };
});

vi.mock('@/features/premium/usePublishInfo', async () => {
  const actual = await vi.importActual<typeof import('@/features/premium/usePublishInfo')>(
    '@/features/premium/usePublishInfo'
  );
  return {
    ...actual,
    usePublishInfo: () => ({
      data: premiumEdges.publishInfo,
      isError: false,
      fetchStatus: premiumEdges.publishFetchStatus,
    }),
  };
});

vi.mock('@/lib/notifications', () => ({
  notifications: notificationsMock,
}));

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <span data-testid="probe-pathname">{location.pathname}</span>
      <span data-testid="probe-search">{location.search}</span>
    </>
  );
}

const SHOW_ROUTE = '/shows/show-1';
// A NON-Overview section: both round-3 findings only show up away from Overview.
const SECTION_ROUTE = '/shows/show-1/results';
const ENTRY_MANAGEMENT_ROUTE = '/shows/show-1/entries';

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  viewer.canManage = true;
  viewer.canOperate = true;
  viewer.isStaff = true;
  viewer.dogCreateOnly = false;
  premiumEdges.generate.mockClear();
  premiumEdges.runPremiumPublishOperation.mockClear();
  premiumEdges.publishExperience.mockClear();
  notificationsMock.error.mockClear();
  premiumEdges.publishInfo = {
    publishedLocator: null,
    publishedAt: null,
    updatedAt: null,
    experienceIsPublished: true,
  };
  premiumEdges.publishFetchStatus = 'idle';
  // The publish store is module scope; a leaked in-flight id would latch the
  // next test's click into a silent no-op.
  usePremiumPublishStore.setState({ byShowId: {} });
  resetPremiumPublishCoordinatorForTests();
});

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: originalMatchMedia,
  });
});

/** Click the header's Actions button and return the launcher it opens. */
async function openActions(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: /^(actions|show tools) and search$/i }));
  return screen.findByTestId('launcher');
}

describe('AppHeader Actions button — secretary on a show route', () => {
  it('renders one labelled Actions button immediately left of the notifications bell', () => {
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByRole('button', { name: /^show tools and search$/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    const bell = screen.getByRole('button', { name: /notifications/i });
    // Node.DOCUMENT_POSITION_FOLLOWING: the bell comes after the trigger.
    expect(trigger.compareDocumentPosition(bell) & 4).toBeTruthy();
  });

  it('opens the launcher on the decided actions, in group order, and no dropdown menu', async () => {
    const user = userEvent.setup();
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByRole('button', { name: /^show tools and search$/i });
    const launcher = await openActions(user);

    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'));
    expect(screen.queryByRole('menu')).toBeNull();
    // The show catalogue in a secretary's order (MYK9-3055): entries and payments first, Close the
    // show in a block of its own after the columns, then Create new, which is on every page
    // (CRUD standard decision 6).
    const labels = launcherRowLabels(launcher);
    const at = (label: string) => labels.indexOf(label);
    expect(labels.slice(-5)).toEqual([
      'Close the show',
      'Add show',
      'Add dog',
      'Add person',
      'Add club',
    ]);
    expect(at('Add entry')).toBeGreaterThanOrEqual(0);
    expect(at('Add entry')).toBeLessThan(at('Edit show details'));
    expect(at('Edit show details')).toBeLessThan(at('Run order (check-in sheet)'));
    expect(at('Run order (check-in sheet)')).toBeLessThan(at('Volunteers'));
  });

  it('heads each group, and gives every row an icon', async () => {
    const user = userEvent.setup();
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const launcher = await openActions(user);
    const entries = within(launcher).getByTestId('header-action-group-tools-entries');
    const setup = within(launcher).getByTestId('header-action-group-tools-setup');
    const create = within(launcher).getByTestId('header-action-group-create');
    expect(launcherRowLabels(entries)[0]).toBe('Add entry');
    expect(launcherRowLabels(setup)[0]).toBe('Edit show details');
    expect(within(create).getByText('Create new')).toBeInTheDocument();
    expect(launcherRowLabels(create)).toEqual(['Add show', 'Add dog', 'Add person', 'Add club']);
    for (const row of within(launcher).getAllByRole('option')) {
      expect(row.querySelector('svg'), row.textContent ?? '').not.toBeNull();
    }
  });

  it.each([
    ['show-add-new-trial', '/secretary/create-show/wizard', '?showId=show-1&mode=add-trials'],
    ['show-add-mail-in-entry', '/secretary/register/show-1', ''],
  ])('takes %s to its canonical route', async (testId, pathname, search) => {
    const user = userEvent.setup();
    render(
      <>
        <AppHeader />
        <LocationProbe />
      </>,
      { initialRoute: SHOW_ROUTE }
    );

    await openActions(user);
    await user.click(screen.getByTestId(`launcher-action-${testId}`));
    await waitFor(() => expect(screen.getByTestId('probe-pathname')).toHaveTextContent(pathname));
    expect(screen.getByTestId('probe-search').textContent).toBe(search);
    expect(screen.queryByTestId('launcher')).toBeNull();
  });
});

describe('AppHeader: the one trigger and Ctrl K open the launcher (MYK9-2754, MYK9-2764)', () => {
  it('has exactly one launcher trigger: no separate Search box or Search button', () => {
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    expect(screen.getAllByTestId('header-actions-trigger')).toHaveLength(1);
    // The one button whose name holds "search" is the trigger itself (WCAG 2.5.3 label-in-name).
    expect(screen.getAllByRole('button', { name: /search/i })).toEqual([
      screen.getByTestId('header-actions-trigger'),
    ]);
    expect(screen.queryByText('Search...')).toBeNull();
  });

  it('shows the Show tools label, the hint and the magnifier in the one trigger', () => {
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByTestId('header-actions-trigger');
    expect(within(trigger).getByText('Show tools')).toBeInTheDocument();
    expect(within(trigger).getByText('search dogs, people, or pick a task')).toBeInTheDocument();
    // The magnifier is the phone form's icon; CSS hides it from md up, where the bar is the cue.
    expect(trigger.querySelector('svg.lucide-search')).toHaveClass('md:hidden');
  });

  it('gives tablet widths a short hint and keeps the key hint for lg and up (MYK9-2995)', () => {
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByTestId('header-actions-trigger');
    // Both hints are in the DOM; CSS shows one per width, so the bar keeps its room beside the
    // bell, guide link and Help on a 768px tablet.
    expect(within(trigger).getByText('Search or pick a task')).toHaveClass(
      'md:inline',
      'lg:hidden'
    );
    expect(within(trigger).getByText('search dogs, people, or pick a task')).toHaveClass(
      'lg:inline'
    );
    expect(within(trigger).getByText(/^(Ctrl K|⌘K)$/)).toHaveClass('hidden', 'lg:inline-flex');
  });

  it("opens it from the trigger on the page's actions, with the cursor in the search field", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const user = userEvent.setup();
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const launcher = await openActions(user);

    await waitFor(() =>
      expect(within(launcher).getByPlaceholderText(/search dogs, people, shows/i)).toHaveFocus()
    );
    expect(within(launcher).getByTestId('launcher-action-show-settings')).toBeInTheDocument();
    // Typing filters straight away.
    await user.keyboard('close');
    expect(launcherRowLabels(within(launcher).getByTestId('launcher-results'))[0]).toBe(
      'Close the show'
    );
  });

  it('hints "Ctrl K" on Windows (MYK9-2755)', () => {
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0',
      maxTouchPoints: 0,
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByTestId('header-actions-trigger');
    expect(within(trigger).getByText('Ctrl K')).toBeInTheDocument();
    expect(within(trigger).queryByText('⌘K')).toBeNull();
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K');
  });

  it('hints "⌘K" on a Mac', () => {
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605',
      maxTouchPoints: 0,
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByTestId('header-actions-trigger');
    expect(within(trigger).getByText('⌘K')).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
  });
});

describe('AppHeader Actions launcher — a club admin who cannot add mail-in entries', () => {
  it('greys mail-in entry and names the reason in the row', async () => {
    viewer.canOperate = false;
    const user = userEvent.setup();
    render(
      <>
        <AppHeader />
        <LocationProbe />
      </>,
      { initialRoute: SHOW_ROUTE }
    );

    const launcher = await openActions(user);

    const item = within(launcher).getByTestId('launcher-action-show-add-mail-in-entry');
    expect(item).toHaveAttribute('data-disabled', 'true');
    expect(item).toHaveTextContent('Trial secretary access only');
    // Only the secretary's choice went away (MYK9-1242): the club admin keeps the own-dog path.
    await user.click(within(launcher).getByText('Add entry for my dog'));
    await waitFor(() =>
      expect(screen.getByTestId('probe-pathname')).toHaveTextContent('/shows/show-1/register')
    );
  });
});

describe('AppHeader Actions button — exhibitor on the same route', () => {
  it('drops the Actions label for an exhibitor whose only item would be Add dog (owner, 2026-10-08)', async () => {
    viewer.canManage = false;
    viewer.canOperate = false;
    viewer.isStaff = false;
    viewer.dogCreateOnly = true;
    const user = userEvent.setup();

    render(<AppHeader />, { initialRoute: '/exhibitor/entries' });

    // The one trigger still searches (MYK9-2764); it just promises no actions.
    expect(screen.queryByRole('button', { name: /^actions and search$/i })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Search' });
    expect(trigger).toBe(screen.getByTestId('header-actions-trigger'));
    expect(within(trigger).queryByText('Actions')).toBeNull();
    expect(trigger.querySelector('svg.lucide-search')).not.toHaveClass('md:hidden');

    await user.click(trigger);
    const launcher = await screen.findByTestId('launcher');
    await waitFor(() =>
      expect(within(launcher).getByPlaceholderText(/search dogs, people, shows/i)).toHaveFocus()
    );
  });

  it.each(['/dogs', '/dogs/d1'])(
    'keeps the button for an Add dog-only exhibitor on %s, where it is the only door (MYK9-1267)',
    async path => {
      viewer.canManage = false;
      viewer.canOperate = false;
      viewer.isStaff = false;
      viewer.dogCreateOnly = true;
      const user = userEvent.setup();

      render(<AppHeader />, { initialRoute: path });
      const launcher = await openActions(user);

      expect(launcherRowLabels(launcher)).toEqual(['Add dog']);
    }
  );

  it('shows it to that exhibitor on their own dog page, where Edit dog joins Add dog', async () => {
    viewer.canManage = false;
    viewer.canOperate = false;
    viewer.isStaff = false;
    viewer.dogCreateOnly = true;
    usePageEditTargetStore.setState({
      target: { kind: 'dog', canEdit: true, run: vi.fn(), title: 'Ruby', extras: [] },
      owner: Symbol('dog'),
    });
    const user = userEvent.setup();

    render(<AppHeader />, { initialRoute: '/dogs/d1' });
    const launcher = await openActions(user);

    expect(launcherRowLabels(launcher)).toEqual(['Edit dog', 'Add dog']);
    // One short group: a single narrow column.
    expect(within(launcher).getByTestId('launcher-columns')).toHaveAttribute('data-columns', '1');
    usePageEditTargetStore.setState({ target: null, owner: null });
  });

  it("runs a page's other action from the launcher, and greys one with its reason", async () => {
    const changePhoto = vi.fn();
    usePageEditTargetStore.setState({
      target: {
        kind: 'person',
        canEdit: true,
        run: vi.fn(),
        title: 'Alex Whitfield',
        extras: [
          { id: 'photo', label: 'Change photo', icon: 'photo', run: changePhoto },
          {
            id: 'status',
            label: 'Suspend account',
            icon: 'status',
            disabledReason: 'You cannot suspend your own account',
            run: vi.fn(),
          },
        ],
      },
      owner: Symbol('person'),
    });
    const user = userEvent.setup();

    render(<AppHeader />, { initialRoute: '/people/p1' });
    const launcher = await openActions(user);
    const page = within(launcher).getByTestId('header-action-group-page');

    expect(within(page).getByText('Alex Whitfield')).toBeInTheDocument();
    const status = within(page).getByTestId('launcher-action-person-status');
    expect(status).toHaveAttribute('data-disabled', 'true');
    expect(status).toHaveTextContent('You cannot suspend your own account');
    await user.click(within(page).getByRole('option', { name: 'Change photo' }));
    expect(changePhoto).toHaveBeenCalledTimes(1);
    usePageEditTargetStore.setState({ target: null, owner: null });
  });

  it('keeps the Actions label on a show the viewer does not manage (MYK9-3056)', () => {
    viewer.canManage = false;
    viewer.canOperate = false;

    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    expect(screen.queryByRole('button', { name: /^show tools and search$/i })).toBeNull();
    expect(screen.getByRole('button', { name: /^actions and search$/i })).toBeInTheDocument();
  });

  it('offers no Actions button rather than a disabled one', () => {
    viewer.canManage = false;
    viewer.canOperate = false;
    viewer.isStaff = false;

    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    expect(screen.queryByRole('button', { name: /^(actions|show tools) and search$/i })).toBeNull();
    expect(screen.queryByText('Add entry')).toBeNull();
    expect(screen.queryByText('Open Show Day')).toBeNull();
  });
});

describe('AppHeader Actions launcher — off a show route', () => {
  it('offers a secretary Create new, and no Show Management link', async () => {
    const user = userEvent.setup();
    // The shows replica has been read and holds no live show (Add entry waits for that read).
    const prior = useShowStore.getState();
    useShowStore.setState({ shows: [], hasLoaded: true });
    onTestFinished(() => useShowStore.setState({ shows: prior.shows, hasLoaded: prior.hasLoaded }));
    render(
      <>
        <AppHeader />
        <LocationProbe />
      </>,
      { initialRoute: '/dogs' }
    );

    const launcher = await openActions(user);

    expect(within(launcher).getByText('Create new')).toBeInTheDocument();
    expect(launcherRowLabels(launcher)).toEqual([
      'Add show',
      'Add entry',
      'Add dog',
      'Add person',
      'Add club',
    ]);
    // MYK9-1490: greyed with its reason, as this secretary has no live show to key for.
    expect(within(launcher).getByTestId('launcher-action-create-entry')).toHaveTextContent(
      ADD_ENTRY_NO_SHOW_REASON
    );
    await user.click(within(launcher).getByText('Add club'));
    await waitFor(() => expect(screen.getByTestId('probe-pathname')).toHaveTextContent('/clubs'));
    expect(screen.getByTestId('probe-search')).toHaveTextContent('?create=true');
  });
});

/**
 * Visible text = what a sighted viewer reads. An `sr-only` span stays in the
 * DOM and in `textContent`, so `textContent` cannot answer "is this trigger
 * icon-only?"; jsdom applies no stylesheet, so neither can `getComputedStyle`.
 * This walks the tree and drops the `sr-only` subtrees, which is the one class
 * that decides it here — and the control test below proves the walk responds to
 * both branches rather than always returning the same thing.
 */
function visibleText(element: HTMLElement): string {
  let out = '';
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? '';
      continue;
    }
    if (node instanceof HTMLElement && !node.classList.contains('sr-only')) {
      out += visibleText(node);
    }
  }
  return out.trim();
}

describe('AppHeader Actions trigger — the wordmark has to fit beside it', () => {
  it('measures visible text correctly on a known fixture (harness control)', () => {
    const fixture = document.createElement('div');
    fixture.innerHTML = '<span class="sr-only">Actions</span><span>Visible</span>';
    expect(visibleText(fixture)).toBe('Visible');

    const bothVisible = document.createElement('div');
    bothVisible.innerHTML = '<span>Actions</span><span>Visible</span>';
    expect(visibleText(bothVisible)).toBe('ActionsVisible');
  });

  // The trigger no longer branches on a media query (MYK9-1729): one DOM at every width, the
  // compact-versus-wide difference is CSS only and header-wordmark-fits.spec.ts measures it.
  it('shows the written label "Show tools" on a show page at every width (MYK9-1729, MYK9-3056)', () => {
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByTestId('header-actions-trigger');
    // The label leads; the hint and key hint after it are CSS-hidden below md (MYK9-2764).
    expect(visibleText(trigger)).toMatch(/^Show tools/);
    expect(within(trigger).getByText('Show tools')).not.toHaveClass('hidden');
    expect(screen.getByRole('button', { name: /^show tools and search$/i })).toBe(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // The "more" glyph that gave a first-time secretary no clue is gone.
    expect(trigger.querySelector('svg.lucide-ellipsis')).toBeNull();
  });
});

/** Classes `default` emits that `outline` does not: the solid primary fill. */
function solidFillClasses(): string[] {
  const outline = new Set(buttonVariants({ variant: 'outline', size: 'touch' }).split(/\s+/));
  return buttonVariants({ variant: 'default', size: 'touch' })
    .split(/\s+/)
    .filter(token => !outline.has(token));
}

describe('AppHeader Actions trigger style (MYK9-1268)', () => {
  it('uses the solid primary variant, not the outline', () => {
    render(<AppHeader />, { initialRoute: SHOW_ROUTE });

    const trigger = screen.getByTestId('header-actions-trigger');
    const fill = solidFillClasses();
    expect(fill).toContain('bg-primary');
    expect(trigger).toHaveClass(...fill);
    // The grey outline's own classes are gone, and the 44px touch size stays.
    expect(trigger).not.toHaveClass('bg-secondary');
    expect(trigger).not.toHaveClass('border');
    expect(trigger).toHaveClass('min-h-11');
    // Level with the 44px search box and icons at every width, never the touch size's 48px.
    expect(trigger).not.toHaveClass('sm:min-h-12');
    // The shared focus ring is still on the filled button.
    expect(trigger).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-ring');
  });
});

describe('AppHeader Actions launcher — the two items that are not plain destinations', () => {
  it('has no premium publish row: the details-panel card is the one verb (MYK9-1298)', async () => {
    const user = userEvent.setup();
    render(<AppHeader />, { initialRoute: SECTION_ROUTE });

    const launcher = await openActions(user);
    // Positive control: the launcher is open and still lists the show's own items.
    expect(within(launcher).getByTestId('launcher-action-show-settings')).toBeInTheDocument();
    expect(
      within(launcher).queryByTestId('launcher-action-show-generate-publish-premium')
    ).not.toBeInTheDocument();
    expect(within(launcher).queryByText(/publish premium/i)).not.toBeInTheDocument();
  });

  it('opens the edit panel over the current section, without leaving it (MYK9-736)', async () => {
    const user = userEvent.setup();
    render(
      <>
        <AppHeader />
        <LocationProbe />
      </>,
      { initialRoute: ENTRY_MANAGEMENT_ROUTE }
    );

    const launcher = await openActions(user);
    const editRow = within(launcher).getByTestId('launcher-action-show-settings');
    expect(editRow).toHaveTextContent('Edit show details');
    await user.click(editRow);

    await waitFor(() => expect(screen.getByTestId('probe-search')).toHaveTextContent('?edit=true'));
    expect(screen.getByTestId('probe-pathname')).toHaveTextContent('/shows/show-1/entries');
  });

  it("keeps the section's own filters when it opens the edit panel", async () => {
    // Entry Management keeps its queue, search and selection in the query
    // string. A bare `?edit=true` link replaced all of it, so closing the panel
    // put the secretary back on an unfiltered list (Codex review, MYK9-736).
    const user = userEvent.setup();
    render(
      <>
        <AppHeader />
        <LocationProbe />
      </>,
      { initialRoute: `${ENTRY_MANAGEMENT_ROUTE}?queue=needs-review&q=rex` }
    );

    const launcher = await openActions(user);
    fireEvent.click(within(launcher).getByTestId('launcher-action-show-settings'));

    await waitFor(() =>
      expect(screen.getByTestId('probe-search')).toHaveTextContent(
        '?queue=needs-review&q=rex&edit=true'
      )
    );
    expect(screen.getByTestId('probe-pathname')).toHaveTextContent('/shows/show-1/entries');
  });
});

/**
 * A detail page registering its Edit (MYK9-928), end to end through the REAL launcher:
 * the page is what the old Edit button was, and the launcher is where its item now lives.
 */
function TrialPageStub({ run, enabled = true }: { run: () => void; enabled?: boolean }) {
  usePageEditAction({
    kind: 'trial',
    enabled,
    run,
    addClassesHref: '/secretary/create-show/wizard?showId=show-1&mode=add-classes&trialId=t1',
  });
  return <p>Trial page</p>;
}

describe('AppHeader Actions launcher — a detail page registers its Edit (MYK9-928)', () => {
  const TRIAL_ROUTE = '/shows/show-1/trials/t1';

  beforeEach(() => {
    usePageEditTargetStore.setState({ target: null, owner: null });
  });

  it('lists the trial group first, then the show catalogue, as three columns, then Create new', async () => {
    const user = userEvent.setup();
    render(
      <>
        <AppHeader />
        <TrialPageStub run={vi.fn()} />
      </>,
      { initialRoute: TRIAL_ROUTE }
    );

    const launcher = await openActions(user);

    expect(launcherRowLabels(launcher).slice(0, 3)).toEqual([
      'Edit trial',
      'Add classes',
      'Add entry',
    ]);
    expect(
      launcherRowLabels(within(launcher).getByTestId('header-action-group-page'))
    ).toHaveLength(2);
    expect(within(launcher).getByTestId('launcher-columns')).toHaveAttribute('data-columns', '3');
  });

  it('runs the page Edit when the item is chosen', async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(
      <>
        <AppHeader />
        <TrialPageStub run={run} />
      </>,
      { initialRoute: TRIAL_ROUTE }
    );

    await openActions(user);
    await user.click(await screen.findByRole('option', { name: 'Edit trial' }));

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('hides the page Edit from a viewer the page did not register it for', async () => {
    const user = userEvent.setup();
    render(
      <>
        <AppHeader />
        <TrialPageStub run={vi.fn()} enabled={false} />
      </>,
      { initialRoute: TRIAL_ROUTE }
    );

    const launcher = await openActions(user);

    expect(within(launcher).queryByRole('option', { name: 'Edit trial' })).not.toBeInTheDocument();
    // Positive control: the show's own list is still there.
    expect(
      within(launcher).getByRole('option', { name: /^Edit show details/ })
    ).toBeInTheDocument();
  });
});
