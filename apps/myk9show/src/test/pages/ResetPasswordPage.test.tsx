import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { testJwt } from '@/features/step-up/stepUpTestTokens';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';

const mockSetPassword = vi.fn();
const mockGetSession = vi.fn();
const mockNavigate = vi.fn();
const mockSignOut = vi.fn();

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

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ signOut: mockSignOut }),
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
    mockSignOut.mockResolvedValue(undefined);
  });

  // MYK9-3836: time running out ends the emailed link's sign-in, on this device only.
  const expectSignedOut = (path = '/reset-password') =>
    waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockSignOut).toHaveBeenCalledWith(path, { thisDeviceOnly: true });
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
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('does not sign out another sign-in when an old link has run out', async () => {
    mockGetSession.mockResolvedValue(sessionOf(tokenOf('u2')));
    resetPage(linkState('s-u1', Date.now() - 16 * 60_000));
    await expectExpired('Request new reset link');
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('signs out when opened after the window has passed', async () => {
    resetPage(linkState('s-u1', Date.now() - 16 * 60_000));
    await expectExpired('Request new reset link');
    await expectSignedOut();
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
    await expectSignedOut();
  });

  // Woken offline past the token's expiry, auth-js answers null but keeps the sign-in stored.
  describe('when only the stored sign-in can be read', () => {
    const storageKey = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const ranOut = () => linkState('s-u1', Date.now() - 16 * 60_000);
    beforeEach(() => {
      mockGetSession.mockResolvedValue({ data: { session: null } });
    });
    afterEach(() => {
      window.localStorage.removeItem(storageKey);
    });
    const store = (token: string) =>
      window.localStorage.setItem(storageKey, JSON.stringify({ access_token: token }));

    it('still signs the link sign-in out', async () => {
      store(u1Token);
      resetPage(ranOut());
      await expectExpired('Request new reset link');
      await expectSignedOut();
    });

    it('leaves a different stored sign-in alone', async () => {
      store(tokenOf('u2'));
      resetPage(ranOut());
      await expectExpired('Request new reset link');
      expect(mockSignOut).not.toHaveBeenCalled();
    });
  });

  it('saves with the verified account token and says so', async () => {
    resetPage();
    await fillAndUpdate();

    expect(mockSetPassword).toHaveBeenCalledWith(u1Token, 'newpassword123');
    expect(await screen.findByText('Password Updated')).toBeVisible();
    // A reload or Back must not find the link again and time out a finished sign-in.
    expect(mockNavigate).toHaveBeenCalledWith('/reset-password', { replace: true, state: null });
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
    resetPage(linkState('s-u1', now));
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New password'), 'newpassword123');
    await user.type(screen.getByLabelText('Confirm password'), 'newpassword123');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 16 * 60_000);
    // Synchronous, so it is the save's own check that answers, not the timer.
    fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await expectExpired('Request new reset link');
    await expectSignedOut();
    expect(mockSetPassword).not.toHaveBeenCalled();
    clock.mockRestore();
  });

  // MYK9-3785: nothing left typed past the window can be revealed or saved.
  describe('left open past the link window', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    const typeBoth = async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.type(await screen.findByLabelText('New password'), 'newpassword123');
      await user.type(screen.getByLabelText('Confirm password'), 'newpassword123');
      return user;
    };
    const passTheWindow = () => act(() => vi.advanceTimersByTimeAsync(15 * 60_000 + 1_000));

    it('stays signed in when the password was saved in time', async () => {
      resetPage();
      const user = await typeBoth();
      await user.click(screen.getByRole('button', { name: 'Update Password' }));
      await screen.findByText('Password Updated');
      await passTheWindow();

      expect(screen.getByText('Password Updated')).toBeVisible();
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('closes the form on its own', async () => {
      resetPage();
      await typeBoth();
      await passTheWindow();

      await expectExpired('Request new reset link');
      await expectSignedOut();
    });

    // A sleeping computer stops timers, so the eye button checks the clock itself.
    it.each([0, 1])('will not reveal field %i once the window has passed', async field => {
      resetPage();
      const user = await typeBoth();
      vi.setSystemTime(Date.now() + 16 * 60_000);
      await user.click(screen.getAllByRole('button', { name: 'Show password' })[field]);

      await expectExpired('Request new reset link');
      await expectSignedOut();
    });

    // A suspended page runs no timer, so nothing readable may be left on it.
    const setHidden = (hidden: boolean) => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(hidden ? 'hidden' : 'visible');
      fireEvent(document, new Event('visibilitychange'));
    };

    it('masks both fields as soon as the page is hidden, keeping what was typed', async () => {
      resetPage();
      const user = await typeBoth();
      for (const eye of screen.getAllByRole('button', { name: 'Show password' }))
        await user.click(eye);
      setHidden(true);

      for (const label of ['New password', 'Confirm password']) {
        expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password');
        expect(screen.getByLabelText(label)).toHaveValue('newpassword123');
      }
    });

    it('closes the form as soon as a page hidden past the window is shown again', async () => {
      resetPage();
      await typeBoth();
      setHidden(true);
      vi.setSystemTime(Date.now() + 16 * 60_000);
      // No timer has run: the return itself must close it.
      act(() => setHidden(false));

      expect(screen.getByRole('heading', { name: 'Link Expired' })).toBeVisible();
      await expectSignedOut();
    });

    it('empties the fields but lets a save already under way report itself', async () => {
      let finish = () => {};
      mockSetPassword.mockReturnValue(new Promise<void>(resolve => (finish = resolve)));
      resetPage();
      const user = await typeBoth();
      await user.click(screen.getByRole('button', { name: 'Update Password' }));
      await passTheWindow();

      expect(screen.getByLabelText('New password')).toHaveValue('');
      expect(screen.getByLabelText('Confirm password')).toHaveValue('');
      expect(mockSignOut).not.toHaveBeenCalled();
      await act(async () => finish());
      expect(await screen.findByText('Password Updated')).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('closes the form if that save then fails', async () => {
      let refuse = () => {};
      mockSetPassword.mockReturnValue(
        new Promise<void>((_resolve, reject) => (refuse = () => reject({ status: 0 })))
      );
      resetPage();
      const user = await typeBoth();
      await user.click(screen.getByRole('button', { name: 'Update Password' }));
      await passTheWindow();
      await act(async () => refuse());
      await act(() => vi.advanceTimersByTimeAsync(1_000));

      await expectExpired('Request new reset link');
      await expectSignedOut();
    });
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

    it('signs out back to its own screen when its window has passed', async () => {
      render(
        <MemoryRouter
          initialEntries={[
            { pathname: '/set-password', state: linkState('s-u1', Date.now() - 16 * 60_000) },
          ]}
        >
          <ResetPasswordPage newAccount />
        </MemoryRouter>
      );

      expect(await screen.findByRole('link', { name: 'Email me a link' })).toBeVisible();
      await expectSignedOut('/set-password');
    });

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
      // Only the link state is dropped; she is not sent on into the app.
      expect(mockNavigate.mock.calls).toEqual([['/set-password', { replace: true, state: null }]]);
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
