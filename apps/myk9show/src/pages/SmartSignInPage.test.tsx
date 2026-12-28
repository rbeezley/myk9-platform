/**
 * Integration tests for the Phase 1b smart-input front door, now with email
 * and password on one screen (MYK9-853).
 *
 * Covers: render + submit gating, the email branch keeping the password field
 * beside the credential field and signing in with one submit, the passcode
 * branch hiding the password field and validating + routing (anonymous), and
 * a signed-in passcode routing through the §2.2 confirmation that attaches a
 * show-scoped grant (assertion-first on setGrant's {showId, role}).
 */

import { forwardRef, useImperativeHandle } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, userEvent } from '@/test/utils/testUtils';
import SmartSignInPage from './SmartSignInPage';
import { markPasscodeReplaced, readPasscodeReplaced } from './passcodeReplaced';
import { stashPasscodeForSignOut } from './passcodeHandoff';

vi.mock('@/components/security/TurnstileChallenge', () => ({
  TurnstileChallenge: forwardRef(function MockTurnstileChallenge(
    props: { onTokenChange: (token: string | null) => void },
    ref
  ) {
    useImperativeHandle(ref, () => ({ reset: () => props.onTokenChange(null) }));
    return (
      <button type="button" onClick={() => props.onTokenChange('turnstile-token')}>
        Complete security check
      </button>
    );
  }),
}));

const navigateSpy = vi.fn();
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigateSpy };
});

const setGrantSpy = vi.fn();
vi.mock('@/store/ringsideGrantStore', () => ({
  useRingsideGrantStore: (selector: (s: unknown) => unknown) =>
    selector({ activeGrant: null, setGrant: setGrantSpy, clearGrant: vi.fn() }),
}));

const useShowQueryMock = vi.fn();
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowQuery: (showId: string) => useShowQueryMock(showId),
}));

const validatePasscodeMock = vi.fn();
vi.mock('./validatePasscode', () => ({
  validatePasscode: (...args: unknown[]) => validatePasscodeMock(...args),
}));

// The account-less branch routes through the anon-session orchestrator (Phase D);
// signed-in tests still drive validatePasscode directly.
const startAnonymousRingsideSessionMock = vi.fn();
vi.mock('./ringsideAnonSession', () => ({
  startAnonymousRingsideSession: (...args: unknown[]) => startAnonymousRingsideSessionMock(...args),
}));

// Held-score adoption (MYK9-1205) is a fire-and-forget service call.
const adoptHeldScoresMock = vi.fn<() => Promise<number>>();
vi.mock('@/services/replication/heldRingsideScores', () => ({
  adoptHeldRingsideScoresForLiveClaim: () => adoptHeldScoresMock(),
}));

const canWorkShowMock = vi.fn<() => Promise<boolean>>();
vi.mock('./accountCanWorkShow', () => ({
  accountCanWorkShow: (...args: unknown[]) => canWorkShowMock(...(args as [])),
}));

let mockUser: { id: string; email?: string; is_anonymous?: boolean } | null = null;
const signOutMock = vi.fn();
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced', queueSize: 0, isOnline: true }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isOnline: true }),
}));
const signInMock = vi.fn();
const signInWithGoogleMock = vi.fn();
const signInWithAppleMock = vi.fn();
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: mockUser,
    userWithRoles: null,
    hasRole: () => false,
    getUserRoles: () => [],
    signOut: signOutMock,
    firstName: 'Jane',
    signIn: signInMock,
    signInWithGoogle: signInWithGoogleMock,
    signInWithApple: signInWithAppleMock,
    loading: false,
  }),
  getPrimaryRole: vi.fn(),
}));

describe('SmartSignInPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adoptHeldScoresMock.mockResolvedValue(0);
    canWorkShowMock.mockResolvedValue(true);
    window.sessionStorage.clear();
    mockUser = null;
    // A handed-off code is checked as soon as the page opens, so every test needs an answer of
    // its own: without this, one test's answer (or none) decides the next one's (MYK9-3705).
    validatePasscodeMock.mockReset().mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    signInMock.mockReset();
    signInWithGoogleMock.mockReset();
    signInWithAppleMock.mockReset();
    useShowQueryMock.mockReset();
    useShowQueryMock.mockReturnValue({ data: undefined });
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('disables Sign in until a valid email is entered, and swaps to Continue for a passcode', async () => {
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    const signInButton = screen.getByTestId('sign-in-button');
    expect(signInButton).toBeDisabled();

    await user.type(screen.getByTestId('credential-input'), 'abc');
    expect(signInButton).toBeDisabled();

    await user.clear(screen.getByTestId('credential-input'));
    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    expect(signInButton).toBeEnabled();

    await user.clear(screen.getByTestId('credential-input'));
    await user.type(screen.getByTestId('credential-input'), 'aa260');
    expect(screen.queryByTestId('sign-in-button')).not.toBeInTheDocument();
    expect(screen.getByTestId('continue-button')).toBeEnabled();
  });

  it('keeps the smart input labelled, described, and sized for touch', () => {
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    const input = screen.getByLabelText('Email or show passcode');
    expect(input).toHaveAttribute('aria-describedby', 'credential-hint credential-help');
    expect(input).toHaveClass('h-11');
    expect(screen.getByTestId('sign-in-button')).toHaveClass('h-11');
    expect(screen.getByRole('button', { name: /continue with google/i })).toHaveClass('h-11');
  });

  it('renders the password field beside the credential field from the start', () => {
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    expect(screen.getByTestId('credential-input')).toBeInTheDocument();
    expect(screen.getByTestId('password-input')).toBeInTheDocument();
  });

  it('never hides the password field while an email is being typed', async () => {
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    expect(screen.getByTestId('password-input')).toBeInTheDocument();
  });

  it('shows account-language heading as soon as an email is typed', async () => {
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');

    expect(screen.getByRole('heading', { name: /sign in to your account/i })).toBeInTheDocument();
  });

  it('signs in with a single submit when email and password are both filled', async () => {
    const user = userEvent.setup();
    signInMock.mockResolvedValue(undefined);
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    await user.type(screen.getByTestId('password-input'), 'password');
    await user.click(screen.getByTestId('sign-in-button'));

    await waitFor(() =>
      expect(signInMock).toHaveBeenCalledWith('jane@example.com', 'password', undefined)
    );
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/'));
  });

  it("a wrong password is explained in plain words, never in the provider's (MYK9-1815)", async () => {
    const user = userEvent.setup();
    signInMock.mockRejectedValue(
      Object.assign(new Error('Invalid login credentials'), {
        code: 'invalid_credentials',
        status: 400,
      })
    );
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    await user.type(screen.getByTestId('password-input'), 'wrong-password');
    await user.click(screen.getByTestId('sign-in-button'));

    expect(
      await screen.findByText(
        'That email or password is not right. Check both and try again, or use "Forgot your password?" below.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/invalid login credentials/i)).toBeNull();
    // The way out the message names is on the page.
    expect(screen.getByText('Forgot your password?')).toBeInTheDocument();
  });

  it('a Google sign-in that cannot start says so plainly', async () => {
    const user = userEvent.setup();
    signInWithGoogleMock.mockRejectedValue(new Error('provider is not enabled'));
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.click(screen.getByRole('button', { name: /continue with google/i }));

    expect(
      await screen.findByText('We could not open Google sign-in. Please try again.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/provider is not enabled/i)).toBeNull();
  });

  it('a passcode takes its own branch and shows no password field', async () => {
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');

    expect(screen.queryByTestId('password-input')).not.toBeInTheDocument();
    expect(screen.getByTestId('continue-button')).toBeEnabled();
  });

  it('focuses the password field and shows a plain error instead of submitting a blank password', async () => {
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    const passwordInput = screen.getByTestId('password-input');
    await user.click(screen.getByTestId('sign-in-button'));

    expect(signInMock).not.toHaveBeenCalled();
    expect(await screen.findByText('Enter your password to sign in.')).toBeInTheDocument();
    expect(passwordInput).toHaveFocus();
  });

  it('shows contextual entry copy when redirectTo points at a show registration route', () => {
    useShowQueryMock.mockReturnValue({ data: { name: 'Heartland Scent Work Classic' } });

    render(<SmartSignInPage />, {
      initialRoute: '/sign-in?redirectTo=%2Fshows%2Fshow-1%2Fregister',
    });

    expect(useShowQueryMock).toHaveBeenCalledWith('show-1');
    expect(
      screen.getByRole('heading', { name: 'Sign in to enter Heartland Scent Work Classic' })
    ).toBeInTheDocument();
  });

  it('password sign-in follows redirectTo instead of the exhibitor fallback', async () => {
    const user = userEvent.setup();
    signInMock.mockResolvedValue(undefined);
    render(<SmartSignInPage />, {
      initialRoute: '/sign-in?redirectTo=%2Fshows%2Fshow-1%2Fregister',
    });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    await user.type(screen.getByTestId('password-input'), 'password');
    await user.click(screen.getByTestId('sign-in-button'));

    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/shows/show-1/register'));
  });

  it('passes a fresh Turnstile token into password sign-in when configured', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    signInMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    await user.type(screen.getByTestId('password-input'), 'password');
    expect(screen.getByTestId('sign-in-button')).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Complete security check' }));
    expect(screen.getByTestId('sign-in-button')).toBeEnabled();
    await user.click(screen.getByTestId('sign-in-button'));

    await waitFor(() =>
      expect(signInMock).toHaveBeenCalledWith('jane@example.com', 'password', 'turnstile-token')
    );
  });

  it('does not reuse one Turnstile token for simultaneous password submissions', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    signInMock.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    await user.type(screen.getByTestId('password-input'), 'password');
    await user.click(screen.getByRole('button', { name: 'Complete security check' }));
    const form = screen.getByTestId('sign-in-button').closest('form');
    fireEvent.submit(form!);
    fireEvent.submit(form!);

    expect(signInMock).toHaveBeenCalledTimes(1);
  });

  it('passes redirectTo into Google sign-in from the first step', async () => {
    const user = userEvent.setup();
    signInWithGoogleMock.mockResolvedValue(undefined);
    render(<SmartSignInPage />, {
      initialRoute: '/sign-in?redirectTo=%2Fshows%2Fshow-1%2Fregister',
    });

    await user.click(screen.getByRole('button', { name: /continue with google/i }));

    expect(signInWithGoogleMock).toHaveBeenCalledWith('/shows/show-1/register');
  });

  it('passes redirectTo into Apple sign-in from the first step', async () => {
    const user = userEvent.setup();
    signInWithAppleMock.mockResolvedValue(undefined);
    render(<SmartSignInPage />, {
      initialRoute: '/sign-in?redirectTo=%2Fshows%2Fshow-1%2Fregister',
    });

    await user.click(screen.getByRole('button', { name: /continue with apple/i }));

    expect(signInWithAppleMock).toHaveBeenCalledWith('/shows/show-1/register');
  });

  it.each([
    { name: 'adopts held scores for the new claim', adopt: () => Promise.resolve(2) },
    { name: 'never waits on a slow adoption', adopt: () => new Promise<number>(() => {}) },
    {
      name: 'is not blocked by a failing adoption',
      adopt: () => Promise.reject(new Error('boom')),
    },
  ])('anonymous passcode $name and still routes straight to ringside', async ({ adopt }) => {
    adoptHeldScoresMock.mockImplementation(adopt);
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    await user.click(screen.getByTestId('continue-button'));
    await user.click(screen.getByTestId('passcode-continue-button'));

    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-x'));
    expect(adoptHeldScoresMock).toHaveBeenCalledTimes(1);
  });

  it('anonymous passcode validates and routes straight to ringside', async () => {
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    await user.click(screen.getByTestId('continue-button'));
    await user.click(screen.getByTestId('passcode-continue-button'));

    await waitFor(() => expect(startAnonymousRingsideSessionMock).toHaveBeenCalledWith('j9f3b'));
    // No name typed → grant carries a minted sessionId but no name.
    expect(setGrantSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        showId: 'show-x',
        role: 'judge',
        passcode: 'j9f3b',
        source: 'passcode',
        sessionId: expect.any(String),
      })
    );
    expect(setGrantSpy.mock.calls[0]?.[0]).not.toHaveProperty('name');
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-x'));
  });

  it('requires Turnstile before creating an anonymous ringside session when configured', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    // The security check belongs to the committed passcode step: the first
    // Continue only commits the branch, so it must not wait on a token.
    expect(screen.getByTestId('continue-button')).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Complete security check' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByTestId('continue-button'));

    expect(screen.getByTestId('passcode-continue-button')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Complete security check' }));
    expect(screen.getByTestId('passcode-continue-button')).toBeEnabled();
    await user.click(screen.getByTestId('passcode-continue-button'));

    await waitFor(() =>
      expect(startAnonymousRingsideSessionMock).toHaveBeenCalledWith('j9f3b', {
        captchaToken: 'turnstile-token',
        requireCaptcha: true,
      })
    );
  });

  it('reuses an existing anonymous session through the stamped-session orchestrator', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    mockUser = { id: 'anon-1', is_anonymous: true };
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    await user.click(screen.getByTestId('continue-button'));
    expect(
      screen.queryByRole('button', { name: 'Complete security check' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByTestId('passcode-continue-button'));

    await waitFor(() => expect(startAnonymousRingsideSessionMock).toHaveBeenCalledWith('j9f3b'));
    expect(validatePasscodeMock).not.toHaveBeenCalled();
  });

  it('passes the optional typed name into the anonymous grant', async () => {
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    // The name field lives on the committed passcode step, never beside the
    // smart input where five characters are still ambiguous.
    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    expect(screen.queryByTestId('display-name-input')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('continue-button'));

    await user.type(screen.getByTestId('display-name-input'), 'Judge Sarah');
    await user.click(screen.getByTestId('passcode-continue-button'));

    await waitFor(() =>
      expect(setGrantSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          showId: 'show-x',
          role: 'judge',
          name: 'Judge Sarah',
          sessionId: expect.any(String),
          source: 'passcode',
        })
      )
    );
  });

  it('does not flash the passcode branch while an email is being typed', async () => {
    // 'secre' is BOTH a valid passcode shape (/^[ajse][a-z0-9]{4}$/) and the
    // first five characters of secretary@..., so a live classification hands the
    // passcode branch's UI to someone typing an email — inserting the name field
    // and mounting a Turnstile iframe, then tearing both down on the 6th key.
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'secre');

    expect(screen.queryByTestId('display-name-input')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Complete security check' })
    ).not.toBeInTheDocument();
  });

  it('does not show the name field for the email branch', async () => {
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'jane@example.com');
    expect(screen.queryByTestId('display-name-input')).not.toBeInTheDocument();
  });

  it('prefills the smart field from a show-access code query param', () => {
    render(<SmartSignInPage />, { initialRoute: '/at-show?code=J9F3B' });

    expect(screen.getByTestId('credential-input')).toHaveValue('J9F3B');
    expect(screen.getByTestId('continue-button')).toBeEnabled();
  });

  it('signed-in passcode confirms, then attaches a show-scoped grant and routes', async () => {
    mockUser = { id: 'user-1' };
    validatePasscodeMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage passcodeOnly />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    await user.click(screen.getByTestId('continue-button'));

    // Confirmation appears with humanized role + show name; no grant yet.
    expect(await screen.findByText('Join this show?')).toBeInTheDocument();
    expect(screen.getByText(/join Spring Trial as a judge/i)).toBeInTheDocument();
    expect(setGrantSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Join show' }));

    expect(setGrantSpy).toHaveBeenCalledWith({
      authUserId: 'user-1',
      showId: 'show-x',
      role: 'judge',
      passcode: 'j9f3b',
      source: 'passcode',
    });
    expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-x');
  });

  it('a signed-in account with no access signs out with the code, and attaches no grant', async () => {
    mockUser = { id: 'user-1' };
    canWorkShowMock.mockResolvedValue(false);
    validatePasscodeMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage passcodeOnly />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'j9f3b');
    await user.click(screen.getByTestId('continue-button'));

    expect(await screen.findByText('Sign out to use this code')).toBeInTheDocument();
    expect(screen.queryByText('Join this show?')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out and use code' }));

    await waitFor(() =>
      expect(signOutMock).toHaveBeenCalledWith('/at-show?passcode=1', { thisDeviceOnly: true })
    );
    expect(window.sessionStorage.getItem('myk9:passcode-handoff')).toContain('j9f3b');
    expect(setGrantSpy).not.toHaveBeenCalled();
  });

  it('a signed-in account with no access still joins with an exhibitor code', async () => {
    mockUser = { id: 'user-1' };
    canWorkShowMock.mockResolvedValue(false);
    validatePasscodeMock.mockResolvedValue({
      ok: true,
      role: 'exhibitor',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage passcodeOnly />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'e9f3b');
    await user.click(screen.getByTestId('continue-button'));

    expect(await screen.findByText('Join this show?')).toBeInTheDocument();
  });

  it('after the sign-out reload, the code is waiting on the last step', async () => {
    window.sessionStorage.setItem(
      'myk9:passcode-handoff',
      JSON.stringify({ passcode: 'j9f3b', at: Date.now() })
    );
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage passcodeOnly />, { initialRoute: '/at-show?passcode=1' });

    await user.click(screen.getByTestId('passcode-continue-button'));

    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-x'));
    expect(startAnonymousRingsideSessionMock).toHaveBeenCalledWith('j9f3b');
    expect(window.sessionStorage.getItem('myk9:passcode-handoff')).toBeNull();
  });

  it('signed-in QR passcode link confirms before routing into ringside', async () => {
    mockUser = { id: 'user-1' };
    validatePasscodeMock.mockResolvedValue({
      ok: true,
      role: 'steward',
      showId: 'show-qr',
      showName: 'QR Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage passcodeOnly />, { initialRoute: '/at-show?code=S7QR9' });

    await user.click(screen.getByTestId('continue-button'));

    expect(await screen.findByText('Join this show?')).toBeInTheDocument();
    expect(screen.getByText(/join QR Trial as a gate steward/i)).toBeInTheDocument();
    expect(setGrantSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Join show' }));

    expect(setGrantSpy).toHaveBeenCalledWith({
      authUserId: 'user-1',
      showId: 'show-qr',
      role: 'steward',
      passcode: 's7qr9',
      source: 'passcode',
    });
    expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-qr');
  });

  it('signed-in passcode confirmation uses the validated passcode snapshot', async () => {
    mockUser = { id: 'user-1' };
    validatePasscodeMock.mockResolvedValue({
      ok: true,
      role: 'judge',
      showId: 'show-x',
      showName: 'Spring Trial',
    });
    const user = userEvent.setup();
    render(<SmartSignInPage passcodeOnly />, { initialRoute: '/sign-in' });

    const input = screen.getByTestId('credential-input');
    await user.type(input, 'J9F3B');
    await user.click(screen.getByTestId('continue-button'));

    expect(await screen.findByText('Join this show?')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'S7QR9');
    await user.click(screen.getByRole('button', { name: 'Join show' }));

    expect(setGrantSpy).toHaveBeenCalledWith({
      authUserId: 'user-1',
      showId: 'show-x',
      role: 'judge',
      passcode: 'j9f3b',
      source: 'passcode',
    });
  });

  it('shows a calm error when the passcode is rejected', async () => {
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: false,
      kind: 'invalid',
      message: "That credential wasn't recognized.",
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'a1234');
    await user.click(screen.getByTestId('continue-button'));
    // The passcode is validated when the committed step submits, so its
    // rejection lands there — beside the Continue that caused it.
    await user.click(screen.getByTestId('passcode-continue-button'));

    expect(await screen.findByText("That credential wasn't recognized.")).toBeInTheDocument();
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('passcode-continue-button')).toBeInTheDocument();
  });

  it('shows a calm connection message in place when the session cannot be started, and lets the judge retry without re-navigating', async () => {
    // MYK9-829: a failed join (bad passcode, refresh failure, unstamped
    // session) must not silently reset the judge to the start with no
    // explanation — the calm message renders in place, on the same step.
    startAnonymousRingsideSessionMock.mockResolvedValue({
      ok: false,
      kind: 'session',
      reason: 'network',
      message: "Couldn't connect. Check your signal and try again.",
    });
    const user = userEvent.setup();
    render(<SmartSignInPage />, { initialRoute: '/sign-in' });

    await user.type(screen.getByTestId('credential-input'), 'a1234');
    await user.click(screen.getByTestId('continue-button'));
    await user.click(screen.getByTestId('passcode-continue-button'));

    expect(
      await screen.findByText("Couldn't connect. Check your signal and try again.")
    ).toBeInTheDocument();
    expect(navigateSpy).not.toHaveBeenCalled();
    // Still on the passcode step, credential preserved — retry needs no
    // re-navigation.
    expect(screen.getByTestId('passcode-continue-button')).toBeInTheDocument();
    expect(screen.queryByTestId('credential-input')).not.toBeInTheDocument();
  });
  describe('already signed in (MYK9-1280)', () => {
    it('shows the signed-in card, with no credential form, for an account session', () => {
      mockUser = { id: 'user-1', email: 'jane@example.com' };
      render(<SmartSignInPage />, { initialRoute: '/sign-in' });

      expect(screen.getByRole('heading', { name: 'You are signed in' })).toBeInTheDocument();
      expect(screen.getByText('Signed in as jane@example.com')).toBeInTheDocument();
      expect(screen.queryByTestId('credential-input')).not.toBeInTheDocument();
      expect(document.querySelector('input[type="email"], input[type="password"]')).toBeNull();
    });

    it('still shows the form for an anonymous ringside session', () => {
      mockUser = { id: 'anon-1', is_anonymous: true };
      render(<SmartSignInPage />, { initialRoute: '/sign-in' });

      expect(screen.getByTestId('credential-input')).toBeInTheDocument();
      expect(screen.queryByText('You are signed in')).not.toBeInTheDocument();
    });

    it('shows the form when signed out', () => {
      render(<SmartSignInPage />, { initialRoute: '/sign-in' });

      expect(screen.getByTestId('credential-input')).toBeInTheDocument();
      expect(screen.queryByText('You are signed in')).not.toBeInTheDocument();
    });
  });

  describe('code-only screen (MYK9-3703, MYK9-3704)', () => {
    it('shows one code box, no sign-in choices, and a way to account sign-in', () => {
      render(<SmartSignInPage passcodeOnly />, { initialRoute: '/at-show' });

      expect(screen.getByRole('heading', { name: 'Helping at a show?' })).toBeInTheDocument();
      expect(screen.getByText('Type the 5-character code from the secretary.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /google|apple/i })).not.toBeInTheDocument();
      expect(screen.queryByText('Create account')).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Sign in with your account instead' })
      ).toHaveAttribute('href', '/sign-in?returnTo=%2Fat-show');
    });

    it('says why Continue is off, ignoring spaces typed inside the code', async () => {
      const user = userEvent.setup();
      render(<SmartSignInPage passcodeOnly />, { initialRoute: '/at-show' });

      await user.type(screen.getByTestId('credential-input'), 's7 k2');

      expect(screen.getByText('Codes are 5 characters. You have typed 4.')).toBeInTheDocument();
      expect(screen.getByTestId('continue-button')).toBeDisabled();

      await user.type(screen.getByTestId('credential-input'), ' m');

      expect(screen.queryByText(/Codes are 5 characters/)).not.toBeInTheDocument();
      expect(screen.getByTestId('continue-button')).toBeEnabled();
    });

    it('keeps a replaced code explained on /sign-in until they choose account sign-in', async () => {
      markPasscodeReplaced();
      const user = userEvent.setup();
      render(<SmartSignInPage />, { initialRoute: '/sign-in?returnTo=%2Fat-show%2Fshow-x' });

      expect(screen.getByRole('heading', { name: 'Enter your new code' })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Your code was replaced. Ask the secretary for the new one. Scores already on this phone are kept.'
      );

      const accountLink = screen.getByRole('link', { name: 'Sign in with your account instead' });
      // Account sign-in returns to the class they were on, not the front door.
      expect(accountLink).toHaveAttribute('href', '/sign-in?returnTo=%2Fat-show%2Fshow-x');
      await user.click(accountLink);

      expect(readPasscodeReplaced()).toBe(false);
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    });

    it('leaves a sign-in that is not for ringside alone', () => {
      markPasscodeReplaced();
      render(<SmartSignInPage />, { initialRoute: '/sign-in?returnTo=%2Fshows%2Fabc' });

      expect(screen.queryByText('Enter your new code')).not.toBeInTheDocument();
    });

    it('drops the replaced-code notice once a new code joins', async () => {
      markPasscodeReplaced();
      startAnonymousRingsideSessionMock.mockResolvedValue({
        ok: true,
        role: 'judge',
        showId: 'show-x',
        showName: 'Spring Trial',
      });
      const user = userEvent.setup();
      render(<SmartSignInPage />, { initialRoute: '/sign-in?returnTo=%2Fat-show' });

      await user.type(screen.getByTestId('credential-input'), 'j9f3b');
      await user.click(screen.getByTestId('continue-button'));
      await user.click(screen.getByTestId('passcode-continue-button'));

      await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-x'));
      expect(readPasscodeReplaced()).toBe(false);
    });
  });

  describe('a scanned judge code (MYK9-3705)', () => {
    const judgeCode = {
      ok: true,
      role: 'judge',
      showId: 'show-9',
      showName: 'Spring Scent Work',
      judgeName: 'Pat Morgan',
      sessionStamped: false,
    };
    const scan = () => {
      stashPasscodeForSignOut('j4x8p');
      return render(<SmartSignInPage passcodeOnly />, { initialRoute: '/at-show' });
    };

    it('names the judge and show, and joins on Start with nothing typed', async () => {
      const user = userEvent.setup();
      validatePasscodeMock.mockResolvedValue(judgeCode);
      startAnonymousRingsideSessionMock.mockResolvedValue({ ...judgeCode, sessionStamped: true });
      scan();

      expect(
        await screen.findByRole('heading', { name: 'You’re scoring for Judge Pat Morgan' })
      ).toBeInTheDocument();
      expect(screen.getByText('Spring Scent Work')).toBeInTheDocument();
      expect(screen.getByText('Opens Pat Morgan’s classes only.')).toBeInTheDocument();
      expect(startAnonymousRingsideSessionMock).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Start' }));
      await waitFor(() => expect(startAnonymousRingsideSessionMock).toHaveBeenCalledWith('j4x8p'));
      await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/at-show/show-9'));
    });

    it('says at once that a replaced code will not work', async () => {
      validatePasscodeMock.mockResolvedValue({
        ok: false,
        kind: 'invalid',
        message: 'That code did not work.',
      });
      scan();

      expect(await screen.findByText('That code did not work.')).toBeInTheDocument();
      expect(screen.getByTestId('passcode-continue-button')).toBeDisabled();
      expect(screen.getByRole('button', { name: /edit/i })).toBeEnabled();
    });

    it('offers Try again, never a join, when the code could not be checked', async () => {
      const user = userEvent.setup();
      validatePasscodeMock.mockResolvedValueOnce({
        ok: false,
        kind: 'error',
        message: 'No signal.',
      });
      validatePasscodeMock.mockResolvedValue(judgeCode);
      scan();

      await user.click(await screen.findByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('button', { name: 'Start' })).toBeEnabled();
      expect(startAnonymousRingsideSessionMock).not.toHaveBeenCalled();
    });

    it('holds the button until the lookup says whose code it is', async () => {
      validatePasscodeMock.mockReturnValue(new Promise(() => {}));
      scan();

      expect(await screen.findByRole('button', { name: 'Checking…' })).toBeDisabled();
      expect(startAnonymousRingsideSessionMock).not.toHaveBeenCalled();
    });

    it('holds the code once Start has been sent', async () => {
      const user = userEvent.setup();
      validatePasscodeMock.mockResolvedValue(judgeCode);
      startAnonymousRingsideSessionMock.mockReturnValue(new Promise(() => {}));
      scan();

      await user.click(await screen.findByRole('button', { name: 'Start' }));
      expect(screen.getByRole('button', { name: /enter a different code/i })).toBeDisabled();
    });

    it('lets a wrong scan be changed', async () => {
      const user = userEvent.setup();
      validatePasscodeMock.mockResolvedValue(judgeCode);
      scan();

      await user.click(await screen.findByRole('button', { name: /enter a different code/i }));
      expect(screen.getByTestId('credential-input')).toHaveValue('');
    });

    it('never takes a signed-in account down the no-account path', () => {
      mockUser = { id: 'user-1' };
      validatePasscodeMock.mockResolvedValue(judgeCode);
      scan();

      expect(screen.getByTestId('credential-input')).toHaveValue('j4x8p');
      expect(screen.queryByTestId('passcode-continue-button')).not.toBeInTheDocument();
      // A preview would use a second sign-in attempt for an answer nobody sees.
      expect(validatePasscodeMock).not.toHaveBeenCalled();
    });

    it('names the judge to a phone that already holds a code session, without joining', async () => {
      mockUser = { id: 'anon-1', is_anonymous: true };
      validatePasscodeMock.mockResolvedValue(judgeCode);
      scan();

      expect(
        await screen.findByRole('heading', { name: 'You’re scoring for Judge Pat Morgan' })
      ).toBeInTheDocument();
      expect(validatePasscodeMock).toHaveBeenCalledWith('j4x8p', { preview: true });
      expect(startAnonymousRingsideSessionMock).not.toHaveBeenCalled();
    });

    it('locks the whole step while joining, judge named or not', async () => {
      const user = userEvent.setup();
      validatePasscodeMock.mockResolvedValue({ ...judgeCode, judgeName: undefined });
      startAnonymousRingsideSessionMock.mockReturnValue(new Promise(() => {}));
      scan();

      await user.click(await screen.findByRole('button', { name: 'Continue' }));
      expect(screen.getByRole('button', { name: /edit/i })).toBeDisabled();
    });
  });
});
