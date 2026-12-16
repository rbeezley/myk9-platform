import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AccountMenuContent } from '@/components/layout/AccountMenuContent';
import { ScopeType, UserRole } from '@/types/auth-types';
import MockShowTestPage from './MockShowTestPage';

const TEST_CLUB = '11111111-1111-4111-8111-111111111111';
const ORDINARY_CLUB = '22222222-2222-4222-8222-222222222222';

const { authState, mockFrom, mockRpc } = vi.hoisted(() => ({
  authState: {
    clubId: '11111111-1111-4111-8111-111111111111',
    role: 'secretary',
    clubsFail: false,
    prefs: null as Record<string, unknown> | null,
    prefsFail: false,
  },
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'tester-1', email: 'tester@example.com' },
    hasRole: (role: string) => role === authState.role,
    signOut: vi.fn(),
    getUserRoles: () => [authState.role],
    userWithRoles: {
      id: 'tester-1',
      roles: [authState.role],
      scopes: [
        {
          userId: 'tester-1',
          roleId: authState.role,
          scopeType: ScopeType.CLUB,
          scopeId: authState.clubId,
          createdAt: new Date(),
        },
      ],
      user_metadata: {},
    },
  }),
}));

vi.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }) }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: true }) }));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced', queueSize: 0 }),
}));
vi.mock('@/services/pwa/refreshApp', () => ({ refreshApp: vi.fn() }));

/** Only TEST_CLUB is marked is_demo; the clubs query answers like the database would. */
function stubDatabase() {
  mockFrom.mockImplementation((table: string) => {
    const empty = { data: [], error: null };
    if (table === 'clubs') {
      return {
        select: () => ({
          in: (_column: string, ids: string[]) => ({
            eq: () =>
              Promise.resolve(
                authState.clubsFail
                  ? { data: null, error: { message: 'offline' } }
                  : { data: ids.includes(TEST_CLUB) ? [{ id: TEST_CLUB }] : [], error: null }
              ),
          }),
        }),
      };
    }
    const read = {
      eq: vi.fn(),
      order: vi.fn(),
      maybeSingle: () =>
        Promise.resolve(
          authState.prefsFail
            ? { data: null, error: { message: 'offline' } }
            : {
                data: authState.prefs ? { preferences: { data: authState.prefs } } : null,
                error: null,
              }
        ),
      then: (resolve: (value: typeof empty) => unknown) => Promise.resolve(empty).then(resolve),
    };
    read.eq.mockReturnValue(read);
    read.order.mockReturnValue(read);
    return { select: () => read };
  });
}

function renderPage() {
  return render(
    <Routes>
      <Route path="/account" element={<div>Account page</div>} />
      <Route path="/account/mock-show-test" element={<MockShowTestPage />} />
    </Routes>,
    { initialRoute: '/account/mock-show-test' }
  );
}

function renderMenu() {
  return render(
    <DropdownMenu open>
      <DropdownMenuTrigger>Account menu</DropdownMenuTrigger>
      <AccountMenuContent
        onAbout={vi.fn()}
        onGuardedSignOut={vi.fn()}
        onConfirmDevAction={vi.fn()}
      />
    </DropdownMenu>
  );
}

// Each test renders the whole 45-step script. On a loaded CI shard one render
// took 3.6 s and three tests ran 8.8 to 10.3 s, so the 10 s default timed one
// out (main run 46200644012). The time is jsdom rendering the page, not typing.
describe('mock show test access (MYK9-2022)', { timeout: 30_000 }, () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockRpc.mockReset();
    stubDatabase();
    authState.clubId = TEST_CLUB;
    authState.role = UserRole.SECRETARY;
    authState.clubsFail = false;
    authState.prefs = null;
    authState.prefsFail = false;
  });

  it('shows the tasks, both rules and the closing questions to a test club secretary', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Mock show test' })).toBeInTheDocument();
    expect(screen.getByText(/Pay only with the test card/)).toBeInTheDocument();
    expect(screen.getByText(/Do not type real email addresses/)).toBeInTheDocument();
    expect(screen.getByText(/Send nothing to the registry/)).toBeInTheDocument();
    expect(screen.getByText(/Keep this page open in its own tab/)).toBeInTheDocument();
    const video = screen.getByRole('link', { name: /How the mock show test works/ });
    expect(video).toHaveAttribute('href', 'https://youtu.be/fq2WyLGooLQ');
    expect(video).toHaveAttribute('target', '_blank');
    // 9 before you start, 4 asking for your club, 45 + 19 + 6 steps in the three stages.
    expect(screen.getAllByRole('checkbox')).toHaveLength(83);
    expect(screen.getByText(/Stage 1: Set up the show, at home/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Asking for your club' })).toBeInTheDocument();
    expect(screen.queryByText(/AKC/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send a note/ })).toBeInTheDocument();
    expect(screen.getByText(/Would you run a real show on this/)).toBeInTheDocument();
  });

  it('saves a tick as its own key and counts it on the task and the stage', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Mock show test' });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /^1\.1 / })).toBeEnabled());

    await user.click(screen.getByRole('checkbox', { name: /^1\.1 / }));

    expect(mockRpc).toHaveBeenCalledWith('merge_user_preferences', {
      p_user_id: 'tester-1',
      p_app: 'myk9show',
      p_category: 'data',
      p_patch: { mockStep1_1: true },
    });
    expect(screen.getByRole('checkbox', { name: /^1\.1 / })).toBeChecked();
    expect(screen.getByLabelText('Task 1: 1 of 8 steps ticked')).toBeInTheDocument();
    expect(screen.getByText('1 of 45')).toBeInTheDocument();
  });

  it('saves both minutes with the task under its own key', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Mock show test' });
    await waitFor(() =>
      expect(
        screen.getByLabelText('Minutes it took', { selector: '#mock-minutes-2' })
      ).toBeEnabled()
    );

    await user.type(
      screen.getByLabelText('Minutes it took', { selector: '#mock-minutes-2' }),
      '30'
    );
    await user.type(
      screen.getByLabelText('Minutes in your Access program (roughly)', {
        selector: '#mock-access-minutes-2',
      }),
      '10'
    );
    await user.tab();

    const patches = mockRpc.mock.calls.map(call => call[1].p_patch);
    expect(patches).toEqual([{ mockTask2: { minutes: 30 } }, { mockTaskAccess2: { minutes: 10 } }]);
  });

  it('saving Access minutes sends a patch holding only mockTaskAccess3', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    authState.prefs = { mockTask3: { done: true, minutes: 15 } };
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Mock show test' });
    const access = await screen.findByLabelText('Minutes in your Access program (roughly)', {
      selector: '#mock-access-minutes-3',
    });
    await waitFor(() => expect(access).toBeEnabled());
    // The older { done, minutes } row still reads as 15 minutes.
    expect(screen.getByLabelText('Minutes it took', { selector: '#mock-minutes-3' })).toHaveValue(
      15
    );

    await user.type(access, '40');
    await user.tab();

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('merge_user_preferences', {
      p_user_id: 'tester-1',
      p_app: 'myk9show',
      p_category: 'data',
      p_patch: { mockTaskAccess3: { minutes: 40 } },
    });
  });

  it('shows no "0 of N" counts when the saved ticks could not be loaded', async () => {
    authState.prefsFail = true;
    renderPage();

    await screen.findByText(/Could not load your ticks and minutes/);
    expect(screen.queryByText(/^\d+ of \d+$/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/steps ticked/)).not.toBeInTheDocument();
  });

  it('with two saves of one tick both failing, ends where it started', async () => {
    const rejects: Array<(error: Error) => void> = [];
    mockRpc.mockImplementation(
      () => new Promise((_resolve, reject) => rejects.push(reject as (error: Error) => void))
    );
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Mock show test' });
    const box = await screen.findByRole('checkbox', { name: /^2\.3 / });
    await waitFor(() => expect(box).toBeEnabled());

    await user.click(box);
    await user.click(box);
    await waitFor(() => expect(rejects).toHaveLength(2));
    rejects[0]!(new Error('offline'));
    rejects[1]!(new Error('offline'));

    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(2));
    await screen.findAllByText(/That tick was not saved/);
    await waitFor(() => expect(box).not.toBeChecked());
  });

  it('says so in plain words and unticks the step when the save fails offline', async () => {
    mockRpc.mockRejectedValue(new TypeError('Failed to fetch'));
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Mock show test' });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /^2\.1 / })).toBeEnabled());

    await user.click(screen.getByRole('checkbox', { name: /^2\.1 / }));

    const messages = await screen.findAllByText(
      /That tick was not saved, so it is not ticked\. You may be offline/
    );
    expect(messages.length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /^2\.1 / })).not.toBeChecked());
    expect(screen.getByLabelText('Task 2: 0 of 4 steps ticked')).toBeInTheDocument();
  });

  it('does not park a tick as saved while the browser is offline: it fails and unticks', async () => {
    mockRpc.mockRejectedValue(new TypeError('Failed to fetch'));
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Mock show test' });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /^2\.2 / })).toBeEnabled());

    onlineManager.setOnline(false);
    try {
      await user.click(screen.getByRole('checkbox', { name: /^2\.2 / }));
      expect((await screen.findAllByText(/That tick was not saved/)).length).toBeGreaterThan(0);
      expect(screen.getByRole('checkbox', { name: /^2\.2 / })).not.toBeChecked();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('sends a secretary of an ordinary club back to the account page', async () => {
    authState.clubId = ORDINARY_CLUB;
    renderPage();

    expect(await screen.findByText('Account page')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Mock show test' })).not.toBeInTheDocument();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('shows the menu item to a test club manager only', async () => {
    renderMenu();
    expect(await screen.findByRole('menuitem', { name: 'Mock show test' })).toHaveAttribute(
      'href',
      '/account/mock-show-test'
    );
  });

  it('gives a secretary of an ordinary club no menu item', async () => {
    authState.clubId = ORDINARY_CLUB;
    renderMenu();

    await screen.findByRole('menuitem', { name: 'Sign out' });
    await waitFor(() => expect(mockFrom).toHaveBeenCalledWith('clubs'));
    expect(screen.queryByRole('menuitem', { name: 'Mock show test' })).not.toBeInTheDocument();
  });

  it('says so, and offers Try again, when the access check fails, instead of redirecting', async () => {
    authState.clubsFail = true;
    renderPage();

    expect(
      await screen.findByText('Could not check your access. Check your connection and try again.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });
});
