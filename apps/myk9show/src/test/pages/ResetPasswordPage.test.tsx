import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import { testJwt } from '@/features/step-up/stepUpTestTokens';
import { resetStepUpStore } from '@/features/step-up/stepUpStore';

const mockUpdateUser = vi.fn();
const mockGetSession = vi.fn();
const mockNavigate = vi.fn();

const mockReauthenticate = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
  },
}));

// The change itself goes through the step-up module's client (MYK9-1208).
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
      reauthenticate: () => mockReauthenticate(),
    },
  },
}));

// A session minted by the recovery link moments ago.
const recoverySession = {
  data: { session: { access_token: testJwt('u1', 30, 'link', 'recovery'), user: { id: 'u1' } } },
};

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

// Where the callback page sends a verified link.
const fromEmailLink = { pathname: '/reset-password', state: { confirmedUserId: 'u1' } };

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStepUpStore();
  });

  it('shows expired message when no active session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/link expired/i)).toBeInTheDocument());
  });

  it('shows password form when session exists', async () => {
    mockGetSession.mockResolvedValue(recoverySession);
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeInTheDocument());
  });

  it('validates passwords match', async () => {
    mockGetSession.mockResolvedValue(recoverySession);
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    const user = userEvent.setup();

    await waitFor(() => screen.getByLabelText(/new password/i));
    await user.type(screen.getByLabelText(/new password/i), 'password123');
    await user.type(screen.getByLabelText(/confirm password/i), 'different');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toHaveAttribute('aria-invalid', 'true');
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('puts a callout under the new password when it is too short, focused', async () => {
    mockGetSession.mockResolvedValue(recoverySession);
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    const user = userEvent.setup();

    await waitFor(() => screen.getByLabelText(/new password/i));
    await user.click(screen.getByRole('button', { name: /update password/i }));

    const field = screen.getByLabelText(/new password/i);
    expect(screen.getByText('Your password needs at least 8 characters.')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', 'new-password-error');
    expect(field).toHaveFocus();
    expect(screen.queryByText(/must be at least 8 characters\./i)).not.toBeInTheDocument();
    expect(mockUpdateUser).not.toHaveBeenCalled();

    await user.type(field, 'password123');
    expect(
      screen.queryByText('Your password needs at least 8 characters.')
    ).not.toBeInTheDocument();
  });

  it('calls updateUser and shows success on valid submit', async () => {
    mockGetSession.mockResolvedValue(recoverySession);
    mockUpdateUser.mockResolvedValue({ error: null });
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    const user = userEvent.setup();

    await waitFor(() => screen.getByLabelText(/new password/i));
    await user.type(screen.getByLabelText(/new password/i), 'newpassword123');
    await user.type(screen.getByLabelText(/confirm password/i), 'newpassword123');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    await waitFor(() =>
      expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'newpassword123' })
    );
    expect(screen.getByText(/password updated/i)).toBeInTheDocument();
  });

  async function submitNewPassword() {
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    const user = userEvent.setup();
    await waitFor(() => screen.getByLabelText(/new password/i));
    await user.type(screen.getByLabelText(/new password/i), 'newpassword123');
    await user.type(screen.getByLabelText(/confirm password/i), 'newpassword123');
    await user.click(screen.getByRole('button', { name: /update password/i }));
    return user;
  }

  // MYK9-1208: an older session changes nothing. It is sent for a new link instead.
  it('an old signed-in session cannot change the password here', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: testJwt('u1', 7_200, 'old'), user: { id: 'u1' } } },
    });
    render(
      <MemoryRouter initialEntries={[fromEmailLink]}>
        <ResetPasswordPage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('link', { name: 'Request new reset link' })).toBeVisible();
    expect(screen.queryByLabelText(/new password/i)).not.toBeInTheDocument();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  // A reload after someone else confirmed on this computer must not adopt their account.
  it('refuses to open for an account the reset link did not verify', async () => {
    mockGetSession.mockResolvedValue(recoverySession);
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/reset-password', state: { confirmedUserId: 'other' } }]}
      >
        <ResetPasswordPage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('link', { name: 'Request new reset link' })).toBeVisible();
  });

  it('when GoTrue asks for the emailed code, shows a code field and sends it as the nonce', async () => {
    mockGetSession.mockResolvedValue(recoverySession);
    mockUpdateUser
      .mockResolvedValueOnce({ error: { code: 'reauthentication_needed', message: 'x' } })
      .mockResolvedValueOnce({ error: null });
    mockReauthenticate.mockResolvedValue({ error: null });
    const user = await submitNewPassword();

    expect(await screen.findByText(/we've emailed you a code/i)).toBeInTheDocument();
    expect(mockReauthenticate).toHaveBeenCalledTimes(1);
    await user.type(screen.getByLabelText('Code from the email'), '654321');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    await waitFor(() =>
      expect(mockUpdateUser).toHaveBeenLastCalledWith({
        password: 'newpassword123',
        nonce: '654321',
      })
    );
    expect(await screen.findByText(/password updated/i)).toBeInTheDocument();
  });

  // MYK9-3770: the screen a just-confirmed sign-up lands on.
  describe('new account', () => {
    const open = (confirmedUserId: string | undefined = 'u1') =>
      render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/set-password',
              search: '?redirectTo=%2Fshows%2F1',
              state: { confirmedUserId },
            },
          ]}
        >
          <ResetPasswordPage newAccount />
        </MemoryRouter>
      );

    it('saves the one password field and goes on to where sign-up was headed', async () => {
      mockGetSession.mockResolvedValue(recoverySession);
      mockUpdateUser.mockResolvedValue({ error: null });
      const user = userEvent.setup();
      open();

      expect(await screen.findByRole('heading', { name: 'Choose your password' })).toBeVisible();
      expect(screen.queryByLabelText(/confirm password/i)).not.toBeInTheDocument();
      await user.type(screen.getByLabelText('Password'), 'a-long-password');
      await user.click(screen.getByRole('button', { name: 'Save password' }));

      expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'a-long-password' });
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/shows/1', { replace: true }));
    });

    it('keeps the password rules on screen and lets her read back what she typed', async () => {
      mockGetSession.mockResolvedValue(recoverySession);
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
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });

    // Two people on one computer: the second confirmation replaces the shared session.
    it('changes nothing when another account signed in after the form opened', async () => {
      mockGetSession.mockResolvedValue(recoverySession);
      const user = userEvent.setup();
      open();
      await user.type(await screen.findByLabelText('Password'), 'a-long-password');

      mockGetSession.mockResolvedValue({
        data: { session: { access_token: testJwt('u2', 30, 'link', 'otp'), user: { id: 'u2' } } },
      });
      await user.click(screen.getByRole('button', { name: 'Save password' }));

      expect(await screen.findByRole('link', { name: 'Email me a link' })).toBeVisible();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });

    // A reload after the second confirmation must not adopt the other account.
    it('refuses to open for an account the link did not confirm', async () => {
      mockGetSession.mockResolvedValue(recoverySession);
      open('someone-else');

      expect(await screen.findByRole('link', { name: 'Email me a link' })).toBeVisible();
      expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    });

    it('offers a new link, not a password prompt, when the form sat too long', async () => {
      mockGetSession.mockResolvedValue(recoverySession);
      const user = userEvent.setup();
      open();
      await user.type(await screen.findByLabelText('Password'), 'a-long-password');

      mockGetSession.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 3600, 'link', 'otp'), user: { id: 'u1' } } },
      });
      await user.click(screen.getByRole('button', { name: 'Save password' }));

      expect(await screen.findByRole('link', { name: 'Email me a link' })).toBeVisible();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });

    // An older signed-in session must not be able to set a password without proof.
    it('asks for a new link when the session did not just come from an email', async () => {
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: testJwt('u1', 3600, 'link', 'otp'), user: { id: 'u1' } } },
      });
      open();

      expect(await screen.findByRole('link', { name: 'Email me a link' })).toHaveAttribute(
        'href',
        '/forgot-password'
      );
      expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    });
  });
});
