import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AuthCallbackPage from '@/pages/AuthCallbackPage';
import { readPendingLink, startPendingLink } from '@/features/auth/pendingLinkSignIn';

const mockVerifyOtp = vi.fn();
const mockGetSession = vi.fn();
const mockOnAuthStateChange = vi.fn();
const mockNavigate = vi.fn();

import { testJwt } from '@/features/step-up/stepUpTestTokens';
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      verifyOtp: (...args: unknown[]) => mockVerifyOtp(...args),
      getSession: (...args: unknown[]) => mockGetSession(...args),
      onAuthStateChange: (...args: unknown[]) => mockOnAuthStateChange(...args),
    },
  },
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

function renderWithRouter(search: string) {
  return render(
    <MemoryRouter initialEntries={[`/auth/callback${search}`]}>
      <AuthCallbackPage />
    </MemoryRouter>
  );
}

describe('AuthCallbackPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    mockOnAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  describe('OTP verification flow', () => {
    // MYK9-3840: a link that signs in before a password exists is recorded, to be ended later.
    it.each([
      ['recovery', '/reset-password'],
      ['invite', '/reset-password'],
      ['signup', '/set-password'],
      ['magiclink', undefined],
    ])('records what a %s link signed in', async (type, screenPath) => {
      mockVerifyOtp.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 0) } },
        error: null,
      });
      renderWithRouter(`?token_hash=abc&type=${type}`);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
      expect(readPendingLink()?.screen).toBe(screenPath);
      expect(readPendingLink()?.sessionId).toBe(screenPath && 's-u1');
    });

    // MYK9-3848: the callback holds the run-out sign-out off, so a failed link hands it back.
    it('leaves for the old password screen when a new link fails after one ran out', async () => {
      startPendingLink({ sessionId: 's-old', verifiedAt: 0, screen: '/set-password' });
      mockVerifyOtp.mockResolvedValue({ data: {}, error: { message: 'expired' } });
      renderWithRouter('?token_hash=abc&type=recovery');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/set-password', { replace: true })
      );
    });

    it('stays on the failed link while an earlier one is still open', async () => {
      startPendingLink({ sessionId: 's-old', verifiedAt: Date.now(), screen: '/set-password' });
      mockVerifyOtp.mockResolvedValue({ data: {}, error: { message: 'expired' } });
      renderWithRouter('?token_hash=abc&type=recovery');
      expect(await screen.findByText(/link may have expired/i)).toBeInTheDocument();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('shows loading state during verification', () => {
      mockVerifyOtp.mockReturnValue(new Promise(() => {}));
      renderWithRouter('?token_hash=abc&type=signup');
      expect(screen.getByRole('status', { name: /verifying your email/i })).toBeInTheDocument();
      expect(document.querySelector('.animate-spin')).toBeNull();
    });

    // MYK9-3770: a confirmed sign-up has no password yet.
    it('asks a confirmed sign-up to choose a password', async () => {
      mockVerifyOtp.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 0) } },
        error: null,
      });
      renderWithRouter('?token_hash=abc&type=signup');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/set-password', {
          replace: true,
          state: { verifiedSessionId: 's-u1', verifiedAt: expect.any(Number) },
        })
      );
    });

    it('carries the return target to the password screen', async () => {
      mockVerifyOtp.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 0) } },
        error: null,
      });
      renderWithRouter(
        '?token_hash=abc&type=signup&redirectTo=%2F%3Fonboarding%3Dtrue%23get-started'
      );
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith(
          '/set-password?redirectTo=%2F%3Fonboarding%3Dtrue%23get-started',
          { replace: true, state: { verifiedSessionId: 's-u1', verifiedAt: expect.any(Number) } }
        )
      );
    });

    it('redirects to reset-password on successful recovery verification', async () => {
      mockVerifyOtp.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 0) } },
        error: null,
      });
      renderWithRouter('?token_hash=abc&type=recovery');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/reset-password', {
          replace: true,
          state: { verifiedSessionId: 's-u1', verifiedAt: expect.any(Number) },
        })
      );
    });

    it('redirects to reset-password on successful invite verification', async () => {
      // MYK9-131. An admin-invited account has no password, so an invite must
      // land on password setup like a recovery does. Falling through to the
      // default target would sign them in once and strand them after that
      // session expired — while the invitation email told them to choose a
      // password. A returnTo is supplied here to prove it does NOT win.
      mockVerifyOtp.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 0) } },
        error: null,
      });
      renderWithRouter('?token_hash=abc&type=invite&returnTo=%2Fadmin%2Fusers');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/reset-password', {
          replace: true,
          state: { verifiedSessionId: 's-u1', verifiedAt: expect.any(Number) },
        })
      );
    });

    it('shows error state when verification fails', async () => {
      mockVerifyOtp.mockResolvedValue({ data: {}, error: { message: 'Token expired' } });
      renderWithRouter(
        '?token_hash=abc&type=signup&returnTo=%2F%3Fonboarding%3Dtrue%23get-started'
      );
      await waitFor(() => expect(screen.getByText(/expired/i)).toBeInTheDocument());
      expect(screen.getByRole('link', { name: /back to sign in/i })).toHaveAttribute(
        'href',
        '/sign-in?redirectTo=%2F%3Fonboarding%3Dtrue%23get-started'
      );
    });
  });

  describe('expired link recovery', () => {
    it.each([
      ['recovery', '', '/forgot-password'],
      ['invite', '', '/forgot-password'],
      ['magiclink', '', '/forgot-password'],
      ['signup', '', '/sign-up?resend=1'],
      ['signup', '&returnTo=%2Fshows%2F1', '/sign-up?returnTo=%2Fshows%2F1&resend=1'],
    ])('offers Send a new link for %s%s', async (type, extra, href) => {
      mockVerifyOtp.mockResolvedValue({ data: {}, error: { message: 'Token expired' } });
      renderWithRouter(`?token_hash=abc&type=${type}${extra}`);
      const link = await screen.findByRole('link', { name: 'Send a new link' });
      expect(link).toHaveAttribute('href', href);
      expect(screen.getByRole('link', { name: /back to sign in/i })).toBeInTheDocument();
    });

    it('does not offer a new link for a timed-out OAuth sign-in', async () => {
      vi.useFakeTimers();
      try {
        renderWithRouter('');
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10000);
        });
        expect(screen.getByText(/took too long/i)).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Send a new link' })).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('OAuth callback flow', () => {
    it('shows loading state for OAuth callback (no query params)', () => {
      renderWithRouter('');
      expect(screen.getByRole('status', { name: /verifying your email/i })).toBeInTheDocument();
      expect(document.querySelector('.animate-spin')).toBeNull();
    });

    it('redirects to home when session is already available', async () => {
      mockGetSession.mockResolvedValue({
        data: { session: { user: { id: '123' } } },
        error: null,
      });
      renderWithRouter('');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true }));
    });

    it('redirects to redirectTo when session is already available', async () => {
      mockGetSession.mockResolvedValue({
        data: { session: { user: { id: '123' } } },
        error: null,
      });
      renderWithRouter('?redirectTo=%2Fshows%2Fshow-1%2Fregister');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/shows/show-1/register', { replace: true })
      );
    });

    it('uses persisted redirect when OAuth callback has no query params', async () => {
      window.sessionStorage.setItem('myk9.signIn.redirectTo', '/shows/show-1/register');
      mockGetSession.mockResolvedValue({
        data: { session: { user: { id: '123' } } },
        error: null,
      });
      renderWithRouter('');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/shows/show-1/register', { replace: true })
      );
      expect(window.sessionStorage.getItem('myk9.signIn.redirectTo')).toBeNull();
    });

    it('redirects to home when auth state changes to SIGNED_IN', async () => {
      mockOnAuthStateChange.mockImplementation((cb: (event: string, session: unknown) => void) => {
        setTimeout(() => cb('SIGNED_IN', { user: { id: '123' } }), 50);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });
      renderWithRouter('');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true }));
    });

    it('redirects auth state changes to redirectTo when provided', async () => {
      mockOnAuthStateChange.mockImplementation((cb: (event: string, session: unknown) => void) => {
        setTimeout(() => cb('SIGNED_IN', { user: { id: '123' } }), 50);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      });
      renderWithRouter('?redirectTo=%2Fshows%2Fshow-1%2Fregister');
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/shows/show-1/register', { replace: true })
      );
    });

    it('shows timeout error when no auth event arrives within 10 seconds', async () => {
      vi.useFakeTimers();
      renderWithRouter('');

      expect(screen.getByRole('status', { name: /verifying your email/i })).toBeInTheDocument();
      expect(document.querySelector('.animate-spin')).toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(10000);
      });

      expect(
        screen.getByText('Signing in took too long. Go back and try again.')
      ).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'We could not sign you in' })).toBeInTheDocument();
      vi.useRealTimers();
    });
  });
});
