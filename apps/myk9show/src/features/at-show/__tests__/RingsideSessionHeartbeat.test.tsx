import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { RingsideSessionHeartbeat } from '../RingsideSessionHeartbeat';

const { authContextMock, getExistingSubscriptionMock, rpcMock, loggerWarnMock } = vi.hoisted(
  () => ({
    authContextMock: {
      user: null as {
        id: string;
        is_anonymous?: boolean;
        app_metadata?: Record<string, unknown>;
      } | null,
    },
    loggerWarnMock: vi.fn(),
    getExistingSubscriptionMock: vi.fn(),
    rpcMock: vi.fn((_name: string, _args?: Record<string, unknown>) =>
      Promise.resolve({ data: null, error: null } as { data: null; error: unknown })
    ),
  })
);
vi.mock('@/utils/logger', () => ({ logger: { warn: loggerWarnMock } }));

vi.mock('@myk9/notifications', () => ({
  getExistingSubscription: getExistingSubscriptionMock,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: null } })),
      signOut: vi.fn(() => Promise.resolve({ error: null })),
    },
  },
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    signInWithGoogle: vi.fn(),
    resetPassword: vi.fn(),
    updatePassword: vi.fn(),
    updateProfile: vi.fn(),
  }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => authContextMock,
}));

function setVisibilityState(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value,
  });
}

function renderHeartbeat() {
  return render(
    <Routes>
      <Route
        path="/at-show/:showId"
        element={
          <RingsideSessionHeartbeat>
            <div>Ringside child</div>
          </RingsideSessionHeartbeat>
        }
      />
    </Routes>,
    { initialRoute: '/at-show/show-1' }
  );
}

describe('RingsideSessionHeartbeat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authContextMock.user = null;
    localStorage.clear();
    setVisibilityState('visible');
    getExistingSubscriptionMock.mockResolvedValue({
      endpoint: 'https://push.example/sub-1',
      keys: { p256dh: 'key', auth: 'auth' },
    });
  });

  afterEach(() => {
    setVisibilityState('visible');
  });

  it('heartbeats while visible and clears presence when hidden or unmounted', async () => {
    localStorage.setItem('dog_favorites_show-1', JSON.stringify([202, '101', 202, '', null]));
    const { unmount } = renderHeartbeat();

    expect(screen.getByText('Ringside child')).toBeInTheDocument();
    await waitFor(() =>
      // SA-011: the heartbeat NEVER sends a raw passcode — authz rides on the
      // signed-in anonymous session's app_metadata claim. p_passcode_or_null is
      // always empty, closing the un-throttled brute-force path.
      expect(rpcMock).toHaveBeenCalledWith('upsert_ringside_session', {
        p_passcode_or_null: '',
        p_subscription_endpoint: 'https://push.example/sub-1',
        p_favorited_armbands: ['202', '101'],
        p_route: '/at-show/show-1',
      })
    );

    setVisibilityState('hidden');
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('clear_ringside_session_presence', {
        p_subscription_endpoint: 'https://push.example/sub-1',
        p_show_id: 'show-1',
      })
    );

    unmount();

    expect(
      rpcMock.mock.calls.filter(([fn]) => fn === 'clear_ringside_session_presence')
    ).toHaveLength(2);
  });

  it('actually dispatches the clear request: the lazy RPC builder is consumed (MYK9-3227)', async () => {
    const sent: string[] = [];
    rpcMock.mockImplementation(((name: string) => ({
      // Like a Supabase builder, nothing is sent until `then` is called.
      then: (resolve: (value: unknown) => unknown) => {
        sent.push(name);
        return Promise.resolve({ data: null, error: null }).then(resolve);
      },
    })) as unknown as typeof rpcMock);
    renderHeartbeat();
    await waitFor(() => expect(sent).toContain('upsert_ringside_session'));

    setVisibilityState('hidden');
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => expect(sent).toContain('clear_ringside_session_presence'));
  });

  it('never sends a raw passcode on any heartbeat (SA-011 claim-path guard)', async () => {
    renderHeartbeat();

    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('upsert_ringside_session', expect.anything())
    );

    const passcodesSent = rpcMock.mock.calls
      .filter(([fn]) => fn === 'upsert_ringside_session')
      .map(([, args]) => (args as { p_passcode_or_null: string }).p_passcode_or_null);

    expect(passcodesSent.length).toBeGreaterThan(0);
    expect(passcodesSent.every(code => code === '')).toBe(true);
  });

  it('sends empty favorite armbands when no favorites are stored', async () => {
    renderHeartbeat();

    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith(
        'upsert_ringside_session',
        expect.objectContaining({
          p_favorited_armbands: [],
        })
      )
    );
  });

  it('sends account-scoped favorites for a non-anonymous user', async () => {
    authContextMock.user = { id: 'user-1', is_anonymous: false };
    localStorage.setItem('dog_favorites_user-1_show-1', JSON.stringify([202]));

    renderHeartbeat();

    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith(
        'upsert_ringside_session',
        expect.objectContaining({
          p_favorited_armbands: ['202'],
        })
      )
    );
  });

  it('does not upsert presence or clear presence when no push endpoint has been found', async () => {
    getExistingSubscriptionMock.mockResolvedValue(null);
    const { unmount } = renderHeartbeat();

    await waitFor(() => expect(getExistingSubscriptionMock).toHaveBeenCalled());

    setVisibilityState('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    unmount();

    // No push endpoint: never upserts presence and never clears it...
    const presenceCalls = rpcMock.mock.calls.filter(
      ([fn]) => fn === 'upsert_ringside_session' || fn === 'clear_ringside_session_presence'
    );
    expect(presenceCalls).toHaveLength(0);
  });

  it('does a push-independent generation check with no endpoint (J1.3)', async () => {
    getExistingSubscriptionMock.mockResolvedValue(null);
    renderHeartbeat();

    // Even without a push subscription, the heartbeat must still detect a
    // revoked (regenerated) passcode via the lightweight generation-check RPC.
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('ringside_claim_generation_current'));
  });

  const upsertCalls = () => rpcMock.mock.calls.filter(([fn]) => fn === 'upsert_ringside_session');
  const claimUser = (role: string) => ({
    id: 'anon-1',
    is_anonymous: true,
    app_metadata: { kind: 'ringside_passcode', show_id: 'show-1', ringside_role: role },
  });

  it.each(['judge', 'steward', 'admin'])(
    'sends no presence for a %s passcode session but still checks revocation',
    async role => {
      authContextMock.user = claimUser(role);
      const { unmount } = renderHeartbeat();

      await waitFor(() =>
        expect(rpcMock).toHaveBeenCalledWith('ringside_claim_generation_current')
      );
      unmount();

      expect(upsertCalls()).toHaveLength(0);
      expect(
        rpcMock.mock.calls.filter(([fn]) => fn === 'clear_ringside_session_presence')
      ).toHaveLength(0);
    }
  );

  it('still sends presence for a signed-in account, whatever its staff roles', async () => {
    authContextMock.user = { id: 'user-1', is_anonymous: false };
    renderHeartbeat();

    await waitFor(() => expect(upsertCalls()).toHaveLength(1));
  });

  it('still sends presence for an exhibitor passcode session', async () => {
    authContextMock.user = claimUser('exhibitor');
    renderHeartbeat();

    await waitFor(() => expect(upsertCalls()).toHaveLength(1));
  });

  describe('background request budget (MYK9-3222)', () => {
    const generationCalls = () =>
      rpcMock.mock.calls.filter(([fn]) => fn === 'ringside_claim_generation_current');

    it('skips the generation check for a confirmed ordinary account with no push endpoint', async () => {
      getExistingSubscriptionMock.mockResolvedValue(null);
      authContextMock.user = { id: 'user-1', is_anonymous: false, app_metadata: {} };
      renderHeartbeat();

      await waitFor(() => expect(getExistingSubscriptionMock).toHaveBeenCalled());
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(rpcMock).not.toHaveBeenCalled();
    });

    it.each([
      ['an unknown identity', null],
      [
        'a passcode session',
        {
          id: 'a',
          is_anonymous: true,
          app_metadata: { kind: 'ringside_passcode', show_id: 'show-1', ringside_role: 'judge' },
        },
      ],
      [
        'an account whose claim says passcode',
        { id: 'u', is_anonymous: false, app_metadata: { kind: 'ringside_passcode' } },
      ],
      ['an account with no is_anonymous flag', { id: 'u' }],
    ])('keeps the revocation check for %s', async (_label, user) => {
      getExistingSubscriptionMock.mockResolvedValue(null);
      authContextMock.user = user;
      renderHeartbeat();

      await waitFor(() => expect(generationCalls()).toHaveLength(1));
    });

    it('does not start a second check while the first is still pending, and recovers when it hangs', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        getExistingSubscriptionMock.mockResolvedValue(null);
        rpcMock.mockImplementation(() => new Promise(() => {}));
        renderHeartbeat();

        await vi.advanceTimersByTimeAsync(0);
        expect(generationCalls()).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(generationCalls()).toHaveLength(1);
        // Past the hung threshold a new check may start, so revocation detection resumes.
        await vi.advanceTimersByTimeAsync(40_000);
        expect(generationCalls().length).toBeGreaterThanOrEqual(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('backs off after a failed check instead of retrying every 30 seconds', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        getExistingSubscriptionMock.mockResolvedValue(null);
        rpcMock.mockImplementation(() =>
          Promise.resolve({ data: null, error: { code: '504', message: 'gateway timeout' } })
        );
        renderHeartbeat();

        await vi.advanceTimersByTimeAsync(0);
        expect(generationCalls()).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(generationCalls()).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(generationCalls().length).toBeGreaterThanOrEqual(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('persistent failure reporting', () => {
    const refuse = (error: unknown) =>
      rpcMock.mockImplementation(() => Promise.resolve({ data: null, error }));
    const tick = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
    };

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('warns once, with the error detail, after three consecutive failures', async () => {
      // Longest jitter makes the waits exact: failures at 0 s, 60 s and 180 s.
      vi.spyOn(Math, 'random').mockReturnValue(1);
      refuse({ code: 'PGRST500', message: 'boom', details: 'more' });
      renderHeartbeat();

      await tick(0);
      await tick(90_000);
      expect(loggerWarnMock).not.toHaveBeenCalled();
      await tick(120_000);
      expect(loggerWarnMock).toHaveBeenCalledTimes(1);
      expect(loggerWarnMock).toHaveBeenCalledWith(
        'Ringside presence heartbeat keeps failing',
        'ringside-heartbeat',
        {
          consecutiveFailures: 3,
          showId: 'show-1',
          code: 'PGRST500',
          message: 'boom',
          details: 'more',
        },
        undefined
      );
      await tick(60_000);
      expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    });

    it('resets the count on a success', async () => {
      // Longest jitter: attempts at 0 s, 60 s (failures), 180 s (success), 210 s, 270 s (failures).
      vi.spyOn(Math, 'random').mockReturnValue(1);
      const outcomes = [true, true, false, true, true];
      let attempt = 0;
      rpcMock.mockImplementation(() => {
        const failed = outcomes[attempt] ?? true;
        attempt += 1;
        return Promise.resolve({
          data: null,
          error: failed ? { code: 'PGRST500', message: 'boom' } : null,
        });
      });
      renderHeartbeat();
      await tick(0);
      await tick(60_000);
      await tick(120_000);
      await tick(30_000);
      await tick(60_000);
      // Two failures, a success, two failures: four failures in total but never three in a row.
      expect(upsertCalls()).toHaveLength(5);
      expect(loggerWarnMock).not.toHaveBeenCalled();
    });

    it.each([
      [
        'a passcode-regenerated error',
        { code: '42501', message: 'Passcode has been regenerated; re-enter a new code' },
      ],
      [
        'an expected not-entered refusal',
        { code: '42501', message: 'account is not entered in exactly one active ringside show' },
      ],
    ])('does not count %s, and keeps the normal 30 s cadence', async (_label, error) => {
      refuse(error);
      renderHeartbeat();
      await tick(0);
      await tick(150_000);
      // A refusal is a real server answer: no backoff, attempts at 0, 30, ... 150 s.
      expect(upsertCalls()).toHaveLength(6);
      expect(loggerWarnMock).not.toHaveBeenCalledWith(
        'Ringside presence heartbeat keeps failing',
        expect.anything(),
        expect.anything(),
        undefined
      );
    });

    it('does not warn for a network failure, but backs off instead of retrying every 30 s', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(1);
      refuse({ message: 'Failed to fetch' });
      renderHeartbeat();
      await tick(0);
      await tick(330_000);
      // Attempts at 0, 60, 180 and 300 s.
      expect(upsertCalls()).toHaveLength(4);
      expect(loggerWarnMock).not.toHaveBeenCalled();
    });

    it('does not count failures while the device is offline', async () => {
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      refuse({ code: 'PGRST500', message: 'boom' });
      renderHeartbeat();
      await tick(0);
      await tick(150_000);
      online.mockRestore();
      expect(loggerWarnMock).not.toHaveBeenCalled();
    });
  });

  describe('navigation inside a show (MYK9-3222)', () => {
    const renderWithNavigation = () =>
      render(
        <Routes>
          <Route
            path="/at-show/:showId/*"
            element={
              <RingsideSessionHeartbeat>
                <NavButtons />
              </RingsideSessionHeartbeat>
            }
          />
        </Routes>,
        { initialRoute: '/at-show/show-1/a' }
      );
    function NavButtons() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/at-show/show-1/b')}>
          go
        </button>
      );
    }

    beforeEach(() => {
      rpcMock.mockImplementation(() => Promise.resolve({ data: null, error: null }));
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('reports the new route right away while healthy, through the same loop', async () => {
      renderWithNavigation();
      await vi.advanceTimersByTimeAsync(0);
      expect(upsertCalls()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(10);
      screen.getByText('go').click();
      await waitFor(() => expect(upsertCalls()).toHaveLength(2));
      expect(upsertCalls()[1]?.[1]).toMatchObject({ p_route: '/at-show/show-1/b' });
      // No second endpoint or revoke-check restart: just one more heartbeat.
      expect(
        rpcMock.mock.calls.filter(([fn]) => fn === 'clear_ringside_session_presence')
      ).toHaveLength(0);
    });

    it('does not stack a request on a pending one when the route changes', async () => {
      rpcMock.mockImplementation(() => new Promise(() => {}));
      renderWithNavigation();
      await vi.advanceTimersByTimeAsync(0);
      screen.getByText('go').click();
      await vi.advanceTimersByTimeAsync(0);
      expect(upsertCalls()).toHaveLength(1);
    });

    it('keeps the backoff across a route change while the database fails', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(1);
      rpcMock.mockImplementation(() =>
        Promise.resolve({ data: null, error: { code: '504', message: 'gateway timeout' } })
      );
      renderWithNavigation();
      await vi.advanceTimersByTimeAsync(0);
      expect(upsertCalls()).toHaveLength(1);
      screen.getByText('go').click();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(upsertCalls()).toHaveLength(1);
    });
  });
});
