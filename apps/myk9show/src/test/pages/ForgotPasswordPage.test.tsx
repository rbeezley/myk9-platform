import { forwardRef, useImperativeHandle } from 'react';
import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';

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

// Mock useAuthContext
const mockResetPassword = vi.fn();
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    resetPassword: mockResetPassword,
  }),
}));

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const renderPage = () =>
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>
    );

  it('renders the reset password form', () => {
    renderPage();
    expect(screen.getByText('Reset your password')).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send Reset Link' })).toBeInTheDocument();
  });

  it('has a link back to sign in', () => {
    renderPage();
    const link = screen.getByRole('link', { name: /sign in/i });
    expect(link).toHaveAttribute('href', '/sign-in');
  });

  it('submits email and shows success state', async () => {
    mockResetPassword.mockResolvedValue(undefined);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() => {
      expect(screen.getByText('Check your email')).toBeInTheDocument();
    });
    expect(mockResetPassword).toHaveBeenCalledWith('user@example.com');
  });

  it('requires and forwards Turnstile verification when configured', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    mockResetPassword.mockResolvedValue(undefined);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    expect(screen.getByRole('button', { name: 'Send Reset Link' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Complete security check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() =>
      expect(mockResetPassword).toHaveBeenCalledWith('user@example.com', 'turnstile-token')
    );
  });

  it('keeps the form open and requests a fresh challenge when CAPTCHA verification fails', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    const captchaError = Object.assign(new Error('Captcha verification failed'), {
      code: 'captcha_failed',
    });
    mockResetPassword.mockRejectedValue(captchaError);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Complete security check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    expect(
      await screen.findByText('Security verification expired. Please complete it again.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send Reset Link' })).toBeDisabled();
  });

  it('does not reuse one token when the form is submitted twice', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    mockResetPassword.mockReturnValue(new Promise(() => undefined));
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Complete security check' }));
    const form = screen.getByRole('button', { name: 'Send Reset Link' }).closest('form');
    fireEvent.submit(form!);
    fireEvent.submit(form!);

    expect(mockResetPassword).toHaveBeenCalledTimes(1);
  });

  it('shows success even when resetPassword throws (prevents email enumeration)', async () => {
    mockResetPassword.mockRejectedValue(new Error('User not found'));
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'nobody@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() => {
      expect(screen.getByText('Check your email')).toBeInTheDocument();
    });
  });

  it('shows error message on network failure', async () => {
    const networkError = new AuthRetryableFetchError('TypeError: Failed to fetch', 0);
    mockResetPassword.mockRejectedValue(networkError);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() => {
      expect(
        screen.getByText('Could not reach myK9Show. Check your connection and try again.')
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
  });

  it('says it could not send the link for a fetch failure that is not a plain network drop', async () => {
    const odd = new AuthRetryableFetchError('Upstream returned garbage', 503);
    mockResetPassword.mockRejectedValue(odd);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    expect(
      await screen.findByText("We couldn't send the reset link. Try again.")
    ).toBeInTheDocument();
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
  });

  it('shows loading state while submitting', async () => {
    let resolveReset: () => void;
    mockResetPassword.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveReset = resolve;
        })
    );
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    expect(screen.getByText('Sending...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sending/i })).toBeDisabled();

    resolveReset!();
    await waitFor(() => {
      expect(screen.getByText('Check your email')).toBeInTheDocument();
    });
  });

  it('requires email field to be filled', () => {
    renderPage();
    const emailInput = screen.getByLabelText('Email address');
    expect(emailInput).toBeRequired();
  });

  it('shows back to sign in link in success state', async () => {
    mockResetPassword.mockResolvedValue(undefined);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'user@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() => {
      expect(screen.getByText('Check your email')).toBeInTheDocument();
    });
    const link = screen.getByRole('link', { name: /back to sign in/i });
    expect(link).toHaveAttribute('href', '/sign-in');
  });

  it('confirmation repeats the address and offers Change email and Send another link', async () => {
    mockResetPassword.mockResolvedValue(undefined);
    renderPage();

    await userEvent.type(screen.getByLabelText('Email address'), 'usr@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

    await waitFor(() => {
      expect(screen.getByText('usr@example.com')).toBeInTheDocument();
    });
    // The 60 second wait stops mashing the button; the label says how long is left.
    expect(screen.getByRole('button', { name: /send another link in \d+s/i })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Change email' }));
    expect(screen.getByLabelText('Email address')).toHaveValue('usr@example.com');
    expect(screen.getByRole('button', { name: 'Send Reset Link' })).toBeInTheDocument();
  });

  it('sends another link once the wait is over', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockResetPassword.mockResolvedValue(undefined);
      renderPage();

      await userEvent.type(screen.getByLabelText('Email address'), 'usr@example.com');
      await userEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));
      await screen.findByText('usr@example.com');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(61_000);
      });
      await userEvent.click(screen.getByRole('button', { name: 'Send another link' }));
      expect(mockResetPassword).toHaveBeenCalledTimes(2);
      expect(mockResetPassword).toHaveBeenLastCalledWith('usr@example.com');
    } finally {
      vi.useRealTimers();
    }
  });
});
