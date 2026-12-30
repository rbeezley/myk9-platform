import { Settings } from 'lucide-react';
import { Routes, Route, useLocation } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';
import { useNotificationStore } from '@/store/notificationStore';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { useRingsideReturnStore } from './ringsideReturnStore';

const mocks = vi.hoisted(() => ({
  auth: {
    hasRole: (_role: unknown): boolean => false,
    userWithRoles: null as unknown,
    isAdmin: false,
    isSecretary: false,
    user: { id: 'u1', is_anonymous: false } as { id: string; is_anonymous: boolean } | null,
    signOut: vi.fn(),
    getUserRoles: (): string[] => [],
  },
  online: true,
  canManage: false,
  dogKind: null as 'staff' | 'exhibitor' | null,
  trials: [] as Record<string, unknown>[],
  show: { clubId: 'club-1', location: '123 Main St, Springfield' } as Record<string, unknown>,
}));

// Nationals is hidden in the app (MYK9-2488); these tests cover it as built.
vi.mock(
  '@/features/registries/akcNationals',
  async () => (await import('@/test/utils/akcNationalsOn')).akcNationalsOn
);
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => mocks.auth }));
// MYK9-2013: the guard reads this device's unsent work at the click.
const unsent = vi.hoisted(() => ({ scores: 0 }));
vi.mock('@/services/replication/unsentWork', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication/unsentWork')>();
  return {
    ...actual,
    readDeviceUnsentWork: async () => ({
      ...actual.EMPTY_UNSENT_WORK,
      unsentScoreCount: unsent.scores,
      total: unsent.scores,
    }),
  };
});
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ canManage: mocks.canManage }),
}));
vi.mock('../useStaffDogGate', () => ({ useDogViewerKind: () => mocks.dogKind }));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => mocks.online }));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced', queueSize: 0 }),
}));
vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { getShowById: vi.fn(async () => mocks.show) },
  replicatedTrialsTable: { getTrialsByShow: vi.fn(async () => mocks.trials) },
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({
    data: {
      secretaries: [
        { personId: 's1', firstName: 'Sam', lastName: 'Secretary', email: 'sam@example.com' },
      ],
      chairmen: [
        { personId: 'c1', firstName: 'Cher', lastName: 'Chair', email: 'cher@example.com' },
      ],
      stewards: [],
    },
  }),
}));
vi.mock('@/components/askq/AskQPanel', () => ({
  AskQPanel: () => <div data-testid="askq-panel" />,
}));

import { RingsideMenu } from './RingsideMenu';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderMenu(route = '/at-show/show-1/class/class-1') {
  return render(
    <>
      <Routes>
        <Route path="*" element={<RingsideMenu showId="show-1" />} />
      </Routes>
      <LocationProbe />
    </>,
    { initialRoute: route }
  );
}

async function openMenu(user: ReturnType<typeof renderMenu>['user']) {
  await user.click(screen.getByRole('button', { name: 'Ringside menu' }));
  return screen.findByRole('navigation', { name: 'Ringside menu' });
}

describe('RingsideMenu', () => {
  beforeEach(() => {
    mocks.auth.hasRole = () => false;
    mocks.auth.userWithRoles = null;
    mocks.auth.isAdmin = false;
    mocks.auth.isSecretary = false;
    mocks.auth.user = { id: 'u1', is_anonymous: false };
    mocks.auth.signOut.mockReset();
    unsent.scores = 0;
    mocks.online = true;
    mocks.canManage = false;
    mocks.dogKind = null;
    mocks.trials = [];
    mocks.show = { clubId: 'club-1', location: '123 Main St, Springfield' };
    useRingsideReturnStore.getState().clear();
    useNotificationStore.setState({ isCenterOpen: false });
    useAskQPanelStore.getState().close();
  });

  // MYK9-3807: the header's ways back, repeated in the menu.
  describe('ways back', () => {
    function renderOn(screenName?: 'classes' | 'entries') {
      return render(
        <>
          <Routes>
            <Route
              path="*"
              element={<RingsideMenu showId="show-1" {...(screenName && { screen: screenName })} />}
            />
          </Routes>
          <LocationProbe />
        </>,
        { initialRoute: '/at-show/show-1/class/class-1' }
      );
    }
    const backRows = (nav: HTMLElement) =>
      within(nav)
        .queryAllByRole('button', { name: /^Back to / })
        .map(row => row.textContent);

    it('offers Classes and Ringside on an entry list to someone without the show desk', async () => {
      const { user } = renderOn('entries');
      const nav = await openMenu(user);
      expect(backRows(nav)).toEqual(['Back to Classes', 'Back to Ringside']);
    });

    it('offers only the way out on the class list', async () => {
      const { user } = renderOn('classes');
      const nav = await openMenu(user);
      expect(backRows(nav)).toEqual(['Back to Ringside']);
    });

    it('offers none on any other screen', async () => {
      const { user } = renderOn();
      const nav = await openMenu(user);
      expect(backRows(nav)).toEqual([]);
    });

    it.each([
      ['Back to Classes', '/at-show/show-1'],
      ['Back to Ringside', '/at-show'],
    ])('%s works offline and leaves no return bar', async (name, path) => {
      mocks.online = false;
      const { user } = renderOn('entries');
      const nav = await openMenu(user);
      await user.click(within(nav).getByRole('button', { name }));
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(path));
      expect(useRingsideReturnStore.getState().target).toBeNull();
    });

    // A club grant, not site admin: proves the menu hands the show's own club to the gate.
    it.each([
      ['club-1', 'Back to Show', '/shows/show-1'],
      ['club-2', 'Back to Ringside', '/at-show'],
    ])('for a secretary of %s offers %s', async (clubId, name, path) => {
      mocks.auth.isSecretary = true;
      mocks.auth.userWithRoles = {
        scopes: [{ scopeType: ScopeType.CLUB, scopeId: clubId, roleId: UserRole.SECRETARY }],
      };
      const { user } = renderOn('entries');
      const nav = await openMenu(user);
      await user.click(await within(nav).findByRole('button', { name }));
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(path));
    });
  });

  it('has a 48px menu button', () => {
    renderMenu();
    const button = screen.getByRole('button', { name: 'Ringside menu' });
    expect(button.className).toMatch(/\bh-12\b/);
    expect(button.className).toMatch(/\bw-12\b/);
  });

  it('mounts its panel under <body>, escaping a sticky z-10 host (MYK9-1666)', async () => {
    const { user, container } = render(
      <header style={{ position: 'sticky', top: 0, zIndex: 10 }}>
        <RingsideMenu showId="show-1" />
      </header>
    );
    await user.click(screen.getByRole('button', { name: 'Ringside menu' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
  });

  it('lists the core items for a signed-in exhibitor, none of them staff-only', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    const labels = within(nav)
      .getAllByRole('button')
      .map(button => button.textContent);
    expect(labels).toEqual([
      'Messages & announcements',
      'Settings',
      'Results',
      'Stats',
      'Show info',
      'Ask for help (AskQ)',
      'Helping today? Enter a code',
      'Sign out',
    ]);
  });

  it('opens code entry without leaving a return bar behind (MYK9-3704)', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Helping today? Enter a code' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/at-show?passcode=1')
    );
    expect(useRingsideReturnStore.getState().target).toBeNull();
  });

  it('opens Settings on Appearance and records the ringside screen to return to', async () => {
    const { user } = renderMenu('/at-show/show-1/class/class-1?tab=a');
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Settings' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/account?section=appearance')
    );
    expect(useRingsideReturnStore.getState().target).toMatchObject({
      returnTo: '/at-show/show-1/class/class-1?tab=a',
      scope: '/account',
    });
  });

  it('opens Stats on the Show Stats view of Results', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Stats' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/shows/show-1?tab=results&resultsView=show-stats'
      )
    );
  });

  it('says Stats needs a connection when offline, and does not navigate', async () => {
    mocks.online = false;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    const stats = within(nav).getByRole('button', { name: /^Stats/ });
    expect(stats).toHaveAttribute('aria-disabled', 'true');
    expect(stats).toHaveTextContent('Needs a connection');
    await user.click(stats);
    expect(screen.getByTestId('location')).toHaveTextContent('/at-show/show-1/class/class-1');
  });

  it('shows Results to a viewer who is not a manager', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Results' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/shows/show-1?tab=results')
    );
  });

  it('sends a show manager to the results page', async () => {
    mocks.canManage = true;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Results' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/shows/show-1/results')
    );
  });

  it('says Results needs a connection when offline, and does not navigate', async () => {
    mocks.online = false;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    const results = within(nav).getByRole('button', { name: /^Results/ });
    expect(results).toHaveAttribute('aria-disabled', 'true');
    expect(results).toHaveTextContent('Needs a connection');
    await user.click(results);
    expect(screen.getByTestId('location')).toHaveTextContent('/at-show/show-1/class/class-1');
    expect(useRingsideReturnStore.getState().target).toBeNull();
  });

  it('keeps Settings usable offline and opens it', async () => {
    mocks.online = false;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    const settings = within(nav).getByRole('button', { name: /^Settings/ });
    expect(settings).not.toHaveAttribute('aria-disabled');
    expect(settings).not.toHaveTextContent('Needs a connection');
    await user.click(settings);
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/account?section=appearance')
    );
  });

  it('keeps Messages & announcements and Sign out usable offline', async () => {
    mocks.online = false;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    for (const name of ['Messages & announcements', 'Sign out']) {
      expect(within(nav).getByRole('button', { name })).not.toHaveAttribute('aria-disabled');
    }
  });

  it('omits Settings for a passcode session', async () => {
    mocks.auth.user = { id: 'anon', is_anonymous: true };
    const { user } = renderMenu();
    const nav = await openMenu(user);
    expect(within(nav).queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('shows contacts, a maps link and a weather link under Show info', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Show info' }));
    const info = await screen.findByTestId('ringside-show-info');
    expect(within(info).getByRole('link', { name: /Sam Secretary/ })).toHaveAttribute(
      'href',
      'mailto:sam@example.com'
    );
    expect(within(info).getByRole('link', { name: /Cher Chair/ })).toHaveAttribute(
      'href',
      'mailto:cher@example.com'
    );
    expect(within(info).getByRole('link', { name: /123 Main St/ })).toHaveAttribute(
      'href',
      expect.stringContaining('https://www.google.com/maps/search/')
    );
    expect(within(info).getByRole('link', { name: 'Weather' })).toHaveAttribute(
      'href',
      expect.stringContaining('weather%20123%20Main%20St')
    );
  });

  it('keeps cached official contacts but explains external maps and weather offline', async () => {
    mocks.online = false;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Show info' }));
    const info = within(await screen.findByTestId('ringside-show-info'));
    expect(info.getByRole('link', { name: /Sam Secretary/ })).toHaveAttribute(
      'href',
      'mailto:sam@example.com'
    );
    expect(info.getByText('123 Main St, Springfield')).toBeInTheDocument();
    expect(info.getByRole('status')).toHaveTextContent('Maps and weather need a connection');
    expect(info.queryByRole('link', { name: 'Weather' })).not.toBeInTheDocument();
  });

  it('opens the Message Center over the screen without navigating', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: /^Messages & announcements/ }));
    await waitFor(() => expect(useNotificationStore.getState().isCenterOpen).toBe(true), {
      timeout: 2000,
    });
    expect(screen.getByTestId('location')).toHaveTextContent('/at-show/show-1/class/class-1');
  });

  it('mounts AskQ only when it is asked for, and opens it', async () => {
    const { user } = renderMenu();
    expect(screen.queryByTestId('askq-panel')).not.toBeInTheDocument();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: /^Ask for help/ }));
    await waitFor(() => expect(useAskQPanelStore.getState().isOpen).toBe(true), {
      timeout: 2000,
    });
    expect(screen.getByTestId('askq-panel')).toBeInTheDocument();
  });

  it('signs out an exhibitor straight away', async () => {
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mocks.auth.signOut).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });

  // MYK9-2013: a passcode session has no staff role, so online it used to sign out silently.
  it('warns a passcode judge online with unsent scores, naming the count', async () => {
    mocks.auth.user = { id: 'anon-1', is_anonymous: true };
    unsent.scores = 2;
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByRole('alertdialog', { name: '2 scores not sent' }, { timeout: 2000 })
    ).toBeVisible();
    expect(mocks.auth.signOut).not.toHaveBeenCalled();
  });

  it('warns before a staff sign-out instead of ending the session', async () => {
    mocks.auth.getUserRoles = () => ['judge'];
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(within(nav).getByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByText('Sign out before a show?', {}, { timeout: 2000 })
    ).toBeInTheDocument();
    expect(mocks.auth.signOut).not.toHaveBeenCalled();
    mocks.auth.getUserRoles = () => [];
  });

  it('opens the Nationals Leaderboard for staff on a nationals show and records where to return', async () => {
    mocks.dogKind = 'staff';
    mocks.show = { ...mocks.show, isNationals: true };
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await user.click(await within(nav).findByRole('button', { name: 'Nationals Leaderboard' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/at-show/show-1/leaderboard')
    );
    expect(useRingsideReturnStore.getState().target).toMatchObject({
      returnTo: '/at-show/show-1/class/class-1',
      scope: '/at-show/show-1/leaderboard',
    });
  });

  it('hides the Nationals Leaderboard on a non-nationals show and from non-staff', async () => {
    mocks.dogKind = 'staff';
    const first = renderMenu();
    const nav = await openMenu(first.user);
    expect(within(nav).queryByRole('button', { name: 'Nationals Leaderboard' })).toBeNull();
    first.unmount();

    mocks.dogKind = null;
    mocks.trials = [];
    mocks.show = { ...mocks.show, isNationals: true };
    const second = renderMenu();
    const nav2 = await openMenu(second.user);
    expect(within(nav2).queryByRole('button', { name: 'Nationals Leaderboard' })).toBeNull();
  });

  // MYK9-1697 (D2): the class list's stacked buttons moved into the menu.
  it('leads with Find a dog and the cheat sheet for a judge on a UKC show', async () => {
    mocks.dogKind = 'staff';
    mocks.trials = [{ id: 't1', registry_id: 'UKC' }];
    const { user } = renderMenu();
    const nav = await openMenu(user);
    await within(nav).findByRole('button', { name: 'Judge setup cheat sheet' });
    const labels = within(nav)
      .getAllByRole('button')
      .map(button => button.textContent);
    expect(labels.slice(0, 3)).toEqual([
      'Find a dog',
      'Judge setup cheat sheet',
      'Messages & announcements',
    ]);

    await user.click(within(nav).getByRole('button', { name: 'Find a dog' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/at-show/show-1/dogs')
    );
  });

  it('offers Find a dog to an exhibitor the finder admits, but never the cheat sheet', async () => {
    mocks.dogKind = 'exhibitor';
    mocks.auth.hasRole = role => role === 'exhibitor';
    mocks.trials = [{ id: 't1', registry_id: 'UKC' }];
    const { user } = renderMenu();
    const nav = await openMenu(user);
    expect(within(nav).getByRole('button', { name: 'Find a dog' })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: 'Judge setup cheat sheet' })).toBeNull();
  });

  it('offers neither door to a viewer the dog finder would turn away, or a cheat sheet on an ASCA show', async () => {
    mocks.trials = [{ id: 't1', registry_id: 'ASCA' }];
    const { user } = renderMenu();
    const nav = await openMenu(user);
    expect(within(nav).queryByRole('button', { name: 'Find a dog' })).toBeNull();
    expect(within(nav).queryByRole('button', { name: 'Judge setup cheat sheet' })).toBeNull();
  });

  // MYK9-1697 (D6): one menu on the entry list.
  it('lists the class actions first under "This class" and runs one after the panel closes', async () => {
    const onRunOrder = vi.fn();
    const { user } = render(
      <RingsideMenu
        showId="show-1"
        classActions={[
          { id: 'run-order', label: 'Set Run Order', icon: Settings, onSelect: onRunOrder },
          {
            id: 'recalculate',
            label: 'Recalculate Placements',
            icon: Settings,
            onSelect: vi.fn(),
            disabled: true,
          },
        ]}
      />,
      { initialRoute: '/at-show/show-1/class/class-1' }
    );
    await user.click(screen.getByRole('button', { name: 'Ringside menu' }));
    const group = await screen.findByRole('region', { name: 'This class' });
    expect(within(group).getByRole('button', { name: 'Recalculate Placements' })).toBeDisabled();

    await user.click(within(group).getByRole('button', { name: 'Set Run Order' }));
    await waitFor(() => expect(onRunOrder).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('names the unread count it shows on the menu button (axe label-content-name-mismatch)', () => {
    useNotificationStore.setState({ unreadCount: 2 });
    try {
      renderMenu();
      const button = screen.getByRole('button', { name: 'Ringside menu, 2 unread' });
      expect(button).toHaveTextContent('2');
    } finally {
      useNotificationStore.setState({ unreadCount: 0 });
    }
  });

  it('has no "This class" group without class actions (the class list)', async () => {
    const { user } = renderMenu('/at-show/show-1');
    await openMenu(user);
    expect(screen.queryByRole('region', { name: 'This class' })).toBeNull();
  });
});
