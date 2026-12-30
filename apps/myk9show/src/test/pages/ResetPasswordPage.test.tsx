import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { testJwt } from '@/features/step-up/stepUpTestTokens';
import ResetPasswordPage from '@/pages/ResetPasswordPage';

const mockSetPassword = vi.fn();
const mockGetSession = vi.fn();
const mockNavigate = vi.fn();

let emitAuthChange: (event: string, session: { access_token: string } | null) => void;

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      onAuthStateChange: (listener: typeof emitAuthChange) => {
        emitAuthChange = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));

vi.mock('@/features/auth/verifiedPassword', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/auth/verifiedPassword')>()),
  setVerifiedPassword: (...args: unknown[]) => mockSetPassword(...args),
}));

/** A session token; a refresh keeps `sessionId`, a new sign-in does not. */
const tokenOf = (userId: string, sessionId = `s-${userId}`, nonce = '') =>
  testJwt(userId, 10, nonce, 'otp', sessionId);
const u1Token = tokenOf('u1');
const sessionWith = (token: string) => ({ access_token: token });
const sessionOf = (token: string) => ({ data: { session: sessionWith(token) } });
const verifiedSession = sessionOf(u1Token);
/** Router state as the callback page writes it. */
const linkState = (verifiedSessionId = 's-u1', verifiedAt = Date.now()) => ({
  verifiedSessionId,
  verifiedAt,
});
const resetPage = (state: object = linkState()) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/reset-password', state }]}>
      <ResetPasswordPage />
    </MemoryRouter>
  );

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue(verifiedSession);
    mockSetPassword.mockResolvedValue(undefined);
  });

  async function fillAndUpdate(password = 'newpassword123') {
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New password'), password);
    await user.type(screen.getByLabelText('Confirm password'), password);
    await user.click(screen.getByRole('button', { name: 'Update Password' }));
    return user;
  }

  const expectExpired = async (name: string) => {
    expect(await screen.findByRole('heading', { name: 'Link Expired' })).toBeVisible();
    expect(await screen.findByRole('link', { name })).toBeVisible();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  };

  it('shows the expired message without a session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    resetPage();
    await expectExpired('Request new reset link');
  });

  // MYK9-1208: being signed in is not enough; only the link's own screen may change it.
  it('asks for a new link when not opened from an emailed link', async () => {
    resetPage({});
    await expectExpired('Request new reset link');
  });

  // A reload after someone else confirmed on this computer must not adopt their account.
  it('refuses to open for an account the link did not verify', async () => {
    resetPage(linkState('s-other'));
    await expectExpired('Request new reset link');
  });

  // Signed out and back in: the old link no longer speaks for the new sign-in.
  it('refuses to open for a later sign-in of the same account', async () => {
    mockGetSession.mockResolvedValue(sessionOf(tokenOf('u1', 's-later')));
    resetPage();
    await expectExpired('Request new reset link');
  });

  it('offers a new link when the server asks to confirm again', async () => {
    mockSetPassword.mockRejectedValue({ status: 400, code: 'reauthentication_needed' });
    resetPage();
    await fillAndUpdate();

    await expectExpired('Request new reset link');
  });

  it('saves with the verified account token and says so', async () => {
    resetPage();
    await fillAndUpdate();

    expect(mockSetPassword).toHaveBeenCalledWith(u1Token, 'newpassword123');
    expect(await screen.findByText('Password Updated')).toBeVisible();
  });

  // Two people on one computer: whoever uses the first one's form must not change it.
  it('changes nothing once another account has signed in', async () => {
    resetPage();
    await screen.findByLabelText('New password');
    mockGetSession.mockResolvedValue(sessionOf(tokenOf('u2')));
    await fillAndUpdate();

    await expectExpired('Request new reset link');
    expect(mockSetPassword).not.toHaveBeenCalled();
  });

  // The next person must not be able to reveal what was typed.
  it.each([
    ['another account signs in', sessionWith(tokenOf('u2'))],
    ['the same account signs in again', sessionWith(tokenOf('u1', 's-later'))],
    ['the account is signed out', null],
  ])('drops the form and what was typed as soon as %s', async (_when, session) => {
    resetPage();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New password'), 'newpassword123');
    act(() => emitAuthChange('SIGNED_IN', session));

    await expectExpired('Request new reset link');
  });

  it('keeps the form when its session token refreshes', async () => {
    resetPage();
    const user = userEvent.setup();
    const field = await screen.findByLabelText('New password');
    await user.type(field, 'newpassword123');
    act(() => emitAuthChange('TOKEN_REFRESHED', sessionWith(tokenOf('u1', 's-u1', 'new'))));

    expect(field).toHaveValue('newpassword123');
  });

  it('offers a new link when the form sat too long', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    resetPage(linkState('s-u1', now));
    await screen.findByLabelText('New password');
    clock.mockReturnValue(now + 16 * 60_000);
    await fillAndUpdate();

    await expectExpired('Request new reset link');
    expect(mockSetPassword).not.toHaveBeenCalled();
    clock.mockRestore();
  });

  it('does not save mismatched or short passwords', async () => {
    resetPage();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New password'), 'newpassword123');
    await user.type(screen.getByLabelText('Confirm password'), 'different123');
    await user.click(screen.getByRole('button', { name: 'Update Password' }));
    expect(await screen.findByText('Passwords do not match.')).toBeVisible();
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('aria-invalid', 'true');
    expect(mockSetPassword).not.toHaveBeenCalled();
  });

  it('puts a callout under the new password when it is too short, focused', async () => {
    resetPage();
    const user = userEvent.setup();
    const field = await screen.findByLabelText('New password');
    await user.click(screen.getByRole('button', { name: 'Update Password' }));

    expect(screen.getByText('Your password needs at least 8 characters.')).toBeVisible();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', 'new-password-error');
    expect(field).toHaveFocus();
    expect(screen.queryByText(/must be at least 8 characters\./i)).not.toBeInTheDocument();
    expect(mockSetPassword).not.toHaveBeenCalled();

    await user.type(field, 'password123');
    expect(
      screen.queryByText('Your password needs at least 8 characters.')
    ).not.toBeInTheDocument();
  });

  it('explains a refused password in plain words', async () => {
    mockSetPassword.mockRejectedValue({ status: 422, code: 'same_password' });
    resetPage();
    await fillAndUpdate();

    expect(await screen.findByText(/that is the password you already have/i)).toBeVisible();
  });

  // MYK9-3770: the screen a just-confirmed sign-up lands on.
  describe('new account', () => {
    const open = () =>
      render(
        <MemoryRouter
          initialEntries={[
            { pathname: '/set-password', search: '?redirectTo=%2Fshows%2F1', state: linkState() },
          ]}
        >
          <ResetPasswordPage newAccount />
        </MemoryRouter>
      );

    it('saves the one password field and goes on to where sign-up was headed', async () => {
      const user = userEvent.setup();
      open();

      expect(await screen.findByRole('heading', { name: 'Choose your password' })).toBeVisible();
      expect(screen.queryByLabelText(/confirm password/i)).not.toBeInTheDocument();
      await user.type(screen.getByLabelText('Password'), 'a-long-password');
      await user.click(screen.getByRole('button', { name: 'Save password' }));

      expect(mockSetPassword).toHaveBeenCalledWith(u1Token, 'a-long-password');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/shows/1', { replace: true }));
    });

    // Someone else signed in while it was saving: do not drop her into their account.
    it('does not continue into the app when the account changed during the save', async () => {
      const user = userEvent.setup();
      mockSetPassword.mockImplementation(async () => {
        mockGetSession.mockResolvedValue(sessionOf(tokenOf('u2')));
        act(() => emitAuthChange('SIGNED_IN', sessionWith(tokenOf('u2'))));
      });
      open();
      await user.type(await screen.findByLabelText('Password'), 'a-long-password');
      await user.click(screen.getByRole('button', { name: 'Save password' }));

      expect(await screen.findByText(/a different account is now signed in/i)).toBeVisible();
      expect(mockSetPassword).toHaveBeenCalledWith(u1Token, 'a-long-password');
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('keeps the password rules on screen and lets her read back what she typed', async () => {
      const user = userEvent.setup();
      open();

      const password = await screen.findByLabelText('Password');
      expect(password).toHaveAttribute('autocomplete', 'new-password');
      expect(password).toHaveAttribute('minlength', '8');
      expect(screen.getByText('At least 8 characters')).toBeVisible();
      expect(password).toHaveAccessibleDescription('At least 8 characters');

      await user.type(password, 'abc');
      expect(password).toHaveAttribute('type', 'password');
      await user.tab();
      expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(password).toHaveAttribute('type', 'text');
      expect(password).toHaveValue('abc');
      await user.click(screen.getByRole('button', { name: 'Hide password' }));
      expect(password).toHaveAttribute('type', 'password');

      await user.click(screen.getByRole('button', { name: 'Save password' }));
      expect(await screen.findByText('Your password needs at least 8 characters.')).toBeVisible();
      expect(mockSetPassword).not.toHaveBeenCalled();
    });
  });
});
