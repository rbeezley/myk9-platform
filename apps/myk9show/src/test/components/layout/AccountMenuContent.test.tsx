import { fireEvent, isInaccessible, screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AccountMenuContent } from '@/components/layout/AccountMenuContent';
import { AccountMenu } from '@/components/layout/AccountMenu';
import { resetAllMockData } from '@/utils/debugUtils';
import { clearDevelopmentCache } from '@/utils/clearDevelopmentCache';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { UserRole } from '@/types/auth-types';
import { usePublishPageManagerView } from '@/features/admin-help/pageManagerView';
import { refreshApp } from '@/services/pwa/refreshApp';

const { authState, networkState, syncState, signOutSpy, themeState, toggleThemeSpy } = vi.hoisted(
  () => ({
    authState: { roles: [] as string[] },
    networkState: { isOnline: true },
    syncState: {
      status: 'synced' as 'synced' | 'pending' | 'offline' | 'error',
      queueSize: 0,
    },
    signOutSpy: vi.fn(),
    themeState: { theme: 'light' as 'light' | 'dark' },
    toggleThemeSpy: vi.fn(),
  })
);
// MYK9-2013: the sign-out guard reads this device's unsent work at the click.
const unsentState = vi.hoisted(() => ({ scores: 0, other: 0, fail: false }));
vi.mock('@/services/replication/unsentWork', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication/unsentWork')>();
  return {
    ...actual,
    readDeviceUnsentWork: async () => {
      if (unsentState.fail) throw new Error('IndexedDB closed');
      return {
        ...actual.EMPTY_UNSENT_WORK,
        unsentScoreCount: unsentState.scores,
        otherChangeCount: unsentState.other,
        total: unsentState.scores + unsentState.other,
      };
    },
  };
});

vi.mock('@/hooks/useProfileForm', () => ({
  useCurrentUserPerson: () => ({ data: null }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'test-user', email: 'test@example.com' },
    hasRole: (role: string) => authState.roles.includes(role),
    signOut: signOutSpy,
    userWithRoles: {
      id: 'person-1',
      roles: authState.roles,
      scopes: [],
      user_metadata: {},
    },
    getUserRoles: () => authState.roles,
  }),
}));

vi.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ theme: themeState.theme, toggleTheme: toggleThemeSpy }),
}));

vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => networkState,
}));

vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => syncState,
}));

vi.mock('@/utils/debugUtils', () => ({
  resetAllMockData: vi.fn(),
}));

vi.mock('@/utils/clearDevelopmentCache', () => ({
  clearDevelopmentCache: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/services/pwa/refreshApp', () => ({ refreshApp: vi.fn() }));

const originalNodeEnv = process.env.NODE_ENV;

function renderOpenAccountMenu(initialRoute?: string) {
  return render(
    <DropdownMenu open>
      <DropdownMenuTrigger>Account menu</DropdownMenuTrigger>
      <AccountMenuContent
        onAbout={vi.fn()}
        onGuardedSignOut={vi.fn()}
        onConfirmDevAction={vi.fn()}
      />
    </DropdownMenu>,
    initialRoute ? { initialRoute } : undefined
  );
}

/** Full host render — the guard dialog lives in AccountMenu, above the menu. */
async function renderAccountMenuAndOpen() {
  const view = render(<AccountMenu variant="header" />);
  await view.user.click(screen.getByRole('button', { name: 'Account menu' }));
  await screen.findByRole('menuitem', { name: 'Sign out' });
  return view;
}

beforeEach(() => {
  authState.roles.length = 0;
  networkState.isOnline = true;
  syncState.status = 'synced';
  syncState.queueSize = 0;
  unsentState.scores = 0;
  unsentState.other = 0;
  unsentState.fail = false;
  signOutSpy.mockClear();
  // themeState is module-scope mutable state, so a test that flips it to dark
  // would leak into every file that runs after it under --sequence.shuffle.
  themeState.theme = 'light';
  toggleThemeSpy.mockClear();
  vi.mocked(refreshApp).mockClear();
  useAskQPanelStore.getState().close();
});

describe('AccountMenuContent page help (MYK9-2396)', () => {
  it('offers the guide section for the manager view a page reports', () => {
    function ReportsManagerView() {
      usePublishPageManagerView(true);
      return null;
    }
    render(
      <>
        <ReportsManagerView />
        <DropdownMenu open>
          <DropdownMenuTrigger>Account menu</DropdownMenuTrigger>
          <AccountMenuContent
            onAbout={vi.fn()}
            onGuardedSignOut={vi.fn()}
            onConfirmDevAction={vi.fn()}
          />
        </DropdownMenu>
      </>,
      { initialRoute: '/shows/abc' }
    );
    expect(screen.getByRole('menuitem', { name: 'Help for this page' })).toHaveAttribute(
      'href',
      'https://help.myk9show.com/guides/secretary-guide#check-the-show-is-ready'
    );
  });

  it('keeps the exhibitor section for a secretary whose page reports no manager view (another club)', () => {
    authState.roles.push(UserRole.SECRETARY);
    renderOpenAccountMenu('/shows/abc');
    expect(screen.getByRole('menuitem', { name: 'Help for this page' })).toHaveAttribute(
      'href',
      'https://help.myk9show.com/guides/exhibitor-guide#section-1--find-a-show'
    );
  });

  it('offers nothing on a page without a guide section', () => {
    authState.roles.push(UserRole.SITE_ADMIN);
    renderOpenAccountMenu('/admin/users');
    expect(screen.queryByRole('menuitem', { name: 'Help for this page' })).not.toBeInTheDocument();
  });
});

describe('AccountMenuContent developer tools', () => {
  beforeEach(() => {
    vi.mocked(resetAllMockData).mockClear();
    vi.mocked(clearDevelopmentCache).mockClear();
  });

  beforeEach(() => {
    authState.roles.push(UserRole.SITE_ADMIN);
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('nests Reset Data and Clear Cache under Developer in development', async () => {
    process.env.NODE_ENV = 'development';

    const { user } = renderOpenAccountMenu();

    expect(screen.getByRole('menuitem', { name: /developer/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /reset data/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /clear cache/i })).not.toBeInTheDocument();

    await user.hover(screen.getByRole('menuitem', { name: /developer/i }));

    expect(await screen.findByRole('menuitem', { name: /reset data/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /clear cache/i })).toBeInTheDocument();
  });

  it('omits the developer group from an exhibitor-only account in development', () => {
    process.env.NODE_ENV = 'development';
    authState.roles.length = 0;
    authState.roles.push(UserRole.EXHIBITOR);

    renderOpenAccountMenu();

    expect(screen.queryByRole('menuitem', { name: /developer/i })).not.toBeInTheDocument();
  });

  it('omits the developer group in production', () => {
    process.env.NODE_ENV = 'production';

    renderOpenAccountMenu();

    expect(screen.queryByRole('menuitem', { name: /developer/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /reset data/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /clear cache/i })).not.toBeInTheDocument();
  });

  it('asks the host to confirm before resetting shared development data', async () => {
    process.env.NODE_ENV = 'development';
    const onConfirmDevAction = vi.fn();
    const { user } = render(
      <DropdownMenu open>
        <DropdownMenuTrigger>Account menu</DropdownMenuTrigger>
        <AccountMenuContent
          onAbout={vi.fn()}
          onGuardedSignOut={vi.fn()}
          onConfirmDevAction={onConfirmDevAction}
        />
      </DropdownMenu>
    );
    await user.hover(screen.getByRole('menuitem', { name: /developer/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /reset data/i }));

    expect(resetAllMockData).not.toHaveBeenCalled();
    expect(onConfirmDevAction).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Reset data', run: resetAllMockData })
    );
  });

  it('resets shared development data only after the host dialog is confirmed', async () => {
    process.env.NODE_ENV = 'development';
    const { user } = await renderAccountMenuAndOpen();
    await user.hover(screen.getByRole('menuitem', { name: /developer/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /reset data/i }));

    const dialog = await screen.findByRole('alertdialog');
    expect(resetAllMockData).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Reset data' }));
    expect(resetAllMockData).toHaveBeenCalledTimes(1);
  });

  it('clears the development cache only after the host dialog is confirmed', async () => {
    process.env.NODE_ENV = 'development';
    const { user } = await renderAccountMenuAndOpen();
    await user.hover(screen.getByRole('menuitem', { name: /developer/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /clear cache/i }));

    const dialog = await screen.findByRole('alertdialog');
    expect(clearDevelopmentCache).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(clearDevelopmentCache).not.toHaveBeenCalled();
  });
});

describe('AccountMenuContent AskQ item (phone consolidation)', () => {
  it('fires the same AskQ handler as the header icon', async () => {
    const { user } = renderOpenAccountMenu();

    const askQItem = screen.getByRole('menuitem', { name: 'Ask for help' });
    expect(askQItem).toBeInTheDocument();
    expect(askQItem.querySelector('[data-icon="askq"]')).toBeInTheDocument();
    await user.click(askQItem);
    expect(useAskQPanelStore.getState().isOpen).toBe(true);
  });
});

describe('AccountMenuContent Restart the app item (MYK9-1549)', () => {
  it('is offered to a non-admin outside development builds and runs the refresh', async () => {
    process.env.NODE_ENV = 'production';
    const { user } = renderOpenAccountMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Restart the app' }));
    expect(refreshApp).toHaveBeenCalledOnce();
    process.env.NODE_ENV = originalNodeEnv;
  });
});

describe('AccountMenuContent Restart the app offline (MYK9-1549)', () => {
  it('is disabled and says it needs a connection', async () => {
    networkState.isOnline = false;
    const { user } = renderOpenAccountMenu();
    const item = screen.getByRole('menuitem', { name: 'Restart the app (needs a connection)' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    await user.click(item);
    expect(refreshApp).not.toHaveBeenCalled();
  });
});

describe('AccountMenuContent appearance item (the one light/dark switch, MYK9-2764)', () => {
  it('toggles the theme', async () => {
    const { user } = renderOpenAccountMenu();

    const item = screen.getByRole('menuitem', { name: 'Dark mode' });
    await user.click(item);

    expect(toggleThemeSpy).toHaveBeenCalledTimes(1);
  });

  it('shows at every width: the signed-in header has no theme icon to stand in on a desktop', () => {
    renderOpenAccountMenu();

    expect(screen.getByRole('menuitem', { name: 'Dark mode' })).not.toHaveClass('md:hidden');
  });

  it('names the mode it switches TO, not the one in effect', () => {
    themeState.theme = 'dark';
    renderOpenAccountMenu();

    expect(screen.getByRole('menuitem', { name: 'Light mode' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Dark mode' })).not.toBeInTheDocument();
  });
});

describe('AccountMenuContent organization', () => {
  it('renders visible dividers between menu groups', () => {
    renderOpenAccountMenu();

    const dividers = screen.getAllByRole('separator');

    expect(dividers.length).toBeGreaterThanOrEqual(3);
    dividers.forEach(divider => expect(divider).toHaveClass('bg-muted-foreground/40'));
  });

  it.each(Object.values(UserRole))(
    'omits destinations and controls owned by primary navigation for %s',
    role => {
      authState.roles.push(role);

      renderOpenAccountMenu();

      expect(screen.queryByRole('menuitem', { name: 'Plan & billing' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Judge Scoring' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Analytics' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Template Management' })
      ).not.toBeInTheDocument();
      // Appearance USED to be asserted absent here: #1521 ("fix(nav): keep theme
      // control in header") kept it out of this menu. The header ran out of room
      // on phones, and MYK9-2764 (owner, 2026-12-04) took the header icon away
      // at every width, so this item is now the one appearance control.
    }
  );

  it('orders assistance, information, and session actions by task', () => {
    renderOpenAccountMenu();

    const itemNames = screen.getAllByRole('menuitem').map(item => item.textContent?.trim());

    // Appearance sits beside AskQ, at every width (MYK9-2764).
    expect(itemNames).toEqual([
      'Account',
      'Ask for help',
      'Dark mode',
      'Help & Guides',
      "What's new",
      'About',
      'Restart the app',
      'Sign out',
    ]);
  });

  it('keeps Sign out neutral until focus or highlight', () => {
    renderOpenAccountMenu();

    const signOut = screen.getByRole('menuitem', { name: 'Sign out' });
    expect(signOut).not.toHaveClass('text-destructive');
    expect(signOut).toHaveClass('focus:text-destructive');
  });
});

describe('AccountMenuContent sign-out guard (MYK9-202)', () => {
  it('signs a plain exhibitor out immediately online — no dialog', async () => {
    authState.roles.push(UserRole.EXHIBITOR);

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    await waitFor(() => expect(signOutSpy).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('warns a secretary online about the venue lockout before signing out', async () => {
    authState.roles.push(UserRole.SECRETARY);

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(signOutSpy).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/cannot sign back in/i);
    // The menu must be gone — the dialog is hosted above it, never beneath it.
    expect(screen.queryByRole('menuitem', { name: 'Sign out' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /sign out anyway/i }));
    expect(signOutSpy).toHaveBeenCalledTimes(1);
  });

  it('lets a staff member cancel out of the warning without signing out', async () => {
    authState.roles.push(UserRole.JUDGE);

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await screen.findByRole('alertdialog');

    await user.click(screen.getByRole('button', { name: /stay signed in/i }));

    expect(signOutSpy).not.toHaveBeenCalled();
  });

  it('blocks with the strongest warning when offline, even for an exhibitor', async () => {
    authState.roles.push(UserRole.EXHIBITOR);
    networkState.isOnline = false;
    syncState.status = 'offline';

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(signOutSpy).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/offline/i);
    expect(dialog).toHaveTextContent(/cannot sign back in until/i);
  });

  it('names the unsent scores in the offline warning', async () => {
    networkState.isOnline = false;
    syncState.status = 'offline';
    unsentState.scores = 3;

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    const dialog = await screen.findByRole('alertdialog', { name: '3 scores not sent' });
    expect(dialog).toHaveTextContent(/cannot sign back in until/i);
  });

  // MYK9-2013: online with no staff role used to sign out silently over unsent scores.
  it('warns an exhibitor-role account online when scores are not sent', async () => {
    authState.roles.push(UserRole.EXHIBITOR);
    unsentState.scores = 2;

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByRole('alertdialog', { name: '2 scores not sent' })).toBeVisible();
    expect(signOutSpy).not.toHaveBeenCalled();
  });

  it('names the count in the staff warning online', async () => {
    authState.roles.push(UserRole.JUDGE);
    unsentState.scores = 1;
    unsentState.other = 1;

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(
      await screen.findByRole('alertdialog', { name: '1 score and 1 other change not sent' })
    ).toBeVisible();
  });

  it('warns when this device could not be checked', async () => {
    authState.roles.push(UserRole.EXHIBITOR);
    unsentState.fail = true;

    const { user } = await renderAccountMenuAndOpen();
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/could not be checked/i);
    expect(signOutSpy).not.toHaveBeenCalled();
  });
});

describe('AccountMenuContent save status', () => {
  it('describes queued edits as local while online', async () => {
    syncState.status = 'pending';
    syncState.queueSize = 1;
    renderOpenAccountMenu();
    await waitFor(() => expect(screen.getByText('Changes saved on this device')).toBeVisible());
  });

  it.each([
    { isOnline: true, status: 'synced' as const, expected: 'All changes saved' },
    { isOnline: true, status: 'pending' as const, expected: 'Checking for changes…' },
    { isOnline: true, status: 'error' as const, expected: 'Some changes need attention' },
    {
      isOnline: false,
      status: 'offline' as const,
      expected: 'Offline. Changes saved on this device',
    },
  ])('shows "$expected" for $status state', ({ isOnline, status, expected }) => {
    networkState.isOnline = isOnline;
    syncState.status = status;

    renderOpenAccountMenu();

    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.queryByText('Online')).not.toBeInTheDocument();
    expect(screen.queryByText('Synced')).not.toBeInTheDocument();
  });
});

describe('AccountMenu accessible trigger', () => {
  it.each([false, true])(
    'keeps the avatar decorative while naming the sidebar control (rail=%s)',
    rail => {
      render(<AccountMenu variant="sidebar" rail={rail} displayName="Pat" roleLabel="Judge" />);
      expect(
        screen.getByRole('button', { name: 'Account menu for Pat, Judge' })
      ).toBeInTheDocument();
      expect(screen.getByText('Pat')).toBeVisible();
      expect(isInaccessible(screen.getByText('P'))).toBe(true);
    }
  );
  it('names the header control without announcing the decorative fallback', () => {
    render(<AccountMenu variant="header" displayName="Pat" />);
    expect(screen.getByRole('button', { name: 'Account menu' })).toBeInTheDocument();
    expect(isInaccessible(screen.getByText('P'))).toBe(true);
  });
});
