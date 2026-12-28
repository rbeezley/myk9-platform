import { forwardRef, useImperativeHandle } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import SignUpPage from '@/pages/SignUpPage';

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

const mockSignUp = vi.fn();
const mockSignInWithGoogle = vi.fn();
const mockSignInWithApple = vi.fn();
const mockResendConfirmationEmail = vi.fn();

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    signUp: mockSignUp,
    resendConfirmationEmail: mockResendConfirmationEmail,
    signInWithGoogle: mockSignInWithGoogle,
    signInWithApple: mockSignInWithApple,
    loading: false,
  }),
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('SignUpPage', () => {
  beforeEach(() => {
    mockSignUp.mockReset();
    mockSignInWithGoogle.mockReset();
    mockSignInWithApple.mockReset();
    mockResendConfirmationEmail.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders a Continue with Google button', () => {
    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeInTheDocument();
  });

  it('passes the return target to Google OAuth', () => {
    render(
      <MemoryRouter initialEntries={['/sign-up?returnTo=%2F%3Fonboarding=true%23get-started']}>
        <SignUpPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText(/I agree to the/i));
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));

    expect(mockSignInWithGoogle).toHaveBeenCalledWith('/?onboarding=true#get-started');
  });

  // MYK9-2048: sign-up is an account and nothing more. A club is asked for on the home
  // page form, so OAuth carries no role intent either.
  it('starts Google OAuth with no role intent', () => {
    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText(/I agree to the/i));
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));

    expect(mockSignInWithGoogle).toHaveBeenCalledWith(undefined);
  });

  describe('one password field (MYK9-1799, owner decision 2026-11-09)', () => {
    it('has one password field and no confirm field', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );

      expect(document.querySelectorAll('input[autocomplete="new-password"]')).toHaveLength(1);
      expect(screen.queryByLabelText(/confirm password/i)).not.toBeInTheDocument();
    });

    it('lets her read back what she typed, from the keyboard too', async () => {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      const password = screen.getByLabelText(/^password$/i);

      await user.type(password, 'abc');
      expect(password).toHaveAttribute('type', 'password');

      // Reachable by Tab: with no confirm field this toggle is the only check on a typo.
      await user.tab();
      expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus();
      await user.keyboard('{Enter}');

      expect(password).toHaveAttribute('type', 'text');
      expect(password).toHaveValue('abc');
    });
  });

  it('puts the agreement above Google and Apple, and says what is missing', () => {
    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );
    const box = screen.getByLabelText(/I agree to the/i);
    const google = screen.getByRole('button', { name: /continue with google/i });
    expect(box.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/check this box first/i)).toBeInTheDocument();
    expect(google).toBeDisabled();
    expect(screen.getByTestId('signup-missing')).toHaveTextContent(
      'tick the agreement box at the top, enter your first and last name, enter your email address, choose a password of at least 8 characters'
    );
    fireEvent.click(box);
    expect(google).toBeEnabled();
    expect(screen.getByTestId('signup-missing')).not.toHaveTextContent('agreement box');
  });

  it('renders an "or" divider between Google button and email form', () => {
    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );
    expect(screen.getByText('or sign up with your email')).toBeInTheDocument();
  });

  describe('TOS Agreement Checkbox', () => {
    it('renders a TOS agreement checkbox', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      expect(screen.getByLabelText(/I agree to the/i)).toBeInTheDocument();
      expect(screen.getByText(/I agree to the/)).toBeInTheDocument();
    });

    it('renders links to Terms of Service and Privacy Policy', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      const tosLink = screen.getByRole('link', { name: /terms of service/i });
      const privacyLink = screen.getByRole('link', { name: /privacy policy/i });
      expect(tosLink).toHaveAttribute('href', '/terms');
      expect(privacyLink).toHaveAttribute('href', '/privacy');
    });

    it('disables Sign up button when checkbox is unchecked', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      expect(screen.getByRole('button', { name: /create account/i })).toBeDisabled();
    });

    it('disables Continue with Google button when checkbox is unchecked', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      expect(screen.getByRole('button', { name: /continue with google/i })).toBeDisabled();
    });

    it('enables Sign up button when checkbox is checked', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      fireEvent.click(screen.getByLabelText(/I agree to the/i));
      expect(screen.getByRole('button', { name: /create account/i })).not.toBeDisabled();
    });

    it('enables Continue with Google button when checkbox is checked', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      fireEvent.click(screen.getByLabelText(/I agree to the/i));
      expect(screen.getByRole('button', { name: /continue with google/i })).not.toBeDisabled();
    });

    it('calls signInWithGoogle when Google button is clicked after checkbox is checked', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      fireEvent.click(screen.getByLabelText(/I agree to the/i));
      fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
      expect(mockSignInWithGoogle).toHaveBeenCalled();
    });

    it('does not call signInWithGoogle when Google button is clicked without checkbox', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      const googleBtn = screen.getByRole('button', { name: /continue with google/i });
      fireEvent.click(googleBtn);
      expect(mockSignInWithGoogle).not.toHaveBeenCalled();
    });

    it('calls signInWithApple when Apple button is clicked after checkbox is checked', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      fireEvent.click(screen.getByLabelText(/I agree to the/i));
      fireEvent.click(screen.getByRole('button', { name: /continue with apple/i }));
      expect(mockSignInWithApple).toHaveBeenCalled();
    });

    it('does not call signInWithApple when Apple button is clicked without checkbox', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      const appleBtn = screen.getByRole('button', { name: /continue with apple/i });
      fireEvent.click(appleBtn);
      expect(mockSignInWithApple).not.toHaveBeenCalled();
    });
  });

  describe('asks for no role (MYK9-2048)', () => {
    it('has no club officer or show secretary ticks', () => {
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );

      expect(screen.queryByText(/I am/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/club officer/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/show secretary/i)).not.toBeInTheDocument();
      // The only checkbox left is the terms agreement.
      expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    });

    it('creates the account with a name and no role intent', async () => {
      const user = userEvent.setup();
      mockSignUp.mockResolvedValue(undefined);

      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );

      await user.type(screen.getByLabelText(/first name/i), 'Pat');
      await user.type(screen.getByLabelText(/last name/i), 'Morgan');
      await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
      await user.type(screen.getByLabelText(/^password$/i), 'password123');
      await user.click(screen.getByLabelText(/i agree to the/i));
      await user.click(screen.getByRole('button', { name: /create account/i }));

      expect(mockSignUp).toHaveBeenCalledWith('pat@example.com', 'password123', {
        firstName: 'Pat',
        lastName: 'Morgan',
      });
    });
  });

  describe('plain errors and one password rule (MYK9-1815)', () => {
    async function fillAndSubmit(password: string) {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );
      await user.type(screen.getByLabelText(/first name/i), 'Pat');
      await user.type(screen.getByLabelText(/last name/i), 'Morgan');
      await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
      await user.type(screen.getByLabelText(/^password$/i), password);
      await user.click(screen.getByLabelText(/i agree to the/i));
      fireEvent.submit(screen.getByRole('button', { name: /create account/i }).closest('form')!);
    }

    it('asks for 8 characters, the same rule as the reset and account pages', async () => {
      await fillAndSubmit('1234567');

      expect(
        await screen.findByText('Your password needs at least 8 characters.')
      ).toBeInTheDocument();
      expect(mockSignUp).not.toHaveBeenCalled();
      expect(screen.getByLabelText(/^password$/i)).toHaveAttribute('minlength', '8');
      expect(screen.getByLabelText(/^password$/i)).toHaveAttribute('placeholder', 'Password');
      // The rule is body text that stays on screen, not a placeholder that vanishes.
      expect(screen.getByText('At least 8 characters')).toBeVisible();
    });

    it('an email that already has an account is explained in plain words', async () => {
      mockSignUp.mockRejectedValue(
        Object.assign(new Error('User already registered'), {
          code: 'user_already_exists',
          status: 422,
        })
      );
      await fillAndSubmit('password123');

      expect(
        await screen.findByText(
          'That email address already has an account. Sign in, or use "Forgot your password?" on the sign-in page.'
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/user already registered/i)).toBeNull();
    });

    it('an error it does not know shows the fallback, never the raw text', async () => {
      mockSignUp.mockRejectedValue(new Error('Database error saving new user'));
      await fillAndSubmit('password123');

      expect(
        await screen.findByText('We could not create your account. Please try again.')
      ).toBeInTheDocument();
      expect(screen.queryByText(/database error/i)).toBeNull();
    });
  });

  it('passes the return target to email signup and resend', async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue(undefined);
    mockResendConfirmationEmail.mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/sign-up?returnTo=%2F%3Fonboarding=true%23get-started']}>
        <SignUpPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/first name/i), 'Pat');
    await user.type(screen.getByLabelText(/last name/i), 'Morgan');
    await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByLabelText(/i agree to the/i));
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(mockSignUp).toHaveBeenCalledWith(
      'pat@example.com',
      'password123',
      { firstName: 'Pat', lastName: 'Morgan' },
      undefined,
      '/?onboarding=true#get-started'
    );

    await user.click(screen.getByRole('button', { name: /resend email/i }));
    expect(mockResendConfirmationEmail).toHaveBeenCalledWith(
      'pat@example.com',
      undefined,
      '/?onboarding=true#get-started'
    );
  });

  it('requires and forwards Turnstile verification for email signup when configured', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/first name/i), 'Pat');
    await user.type(screen.getByLabelText(/last name/i), 'Morgan');
    await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByLabelText(/i agree to the/i));
    expect(screen.getByRole('button', { name: /create account/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Complete security check' }));
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(mockSignUp).toHaveBeenCalledWith(
      'pat@example.com',
      'password123',
      {
        firstName: 'Pat',
        lastName: 'Morgan',
      },
      'turnstile-token'
    );
  });

  it('does not reuse one Turnstile token for simultaneous signup submissions', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
    mockSignUp.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/first name/i), 'Pat');
    await user.type(screen.getByLabelText(/last name/i), 'Morgan');
    await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByLabelText(/i agree to the/i));
    await user.click(screen.getByRole('button', { name: 'Complete security check' }));
    const form = screen.getByRole('button', { name: /create account/i }).closest('form');
    fireEvent.submit(form!);
    fireEvent.submit(form!);

    expect(mockSignUp).toHaveBeenCalledTimes(1);
  });

  describe('resend confirmation email', () => {
    /** Fill the form with a valid exhibitor signup and submit to reach the "Check your email" screen. */
    async function reachConfirmationScreen(user: ReturnType<typeof userEvent.setup>) {
      mockSignUp.mockResolvedValue(undefined);

      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );

      await user.type(screen.getByLabelText(/first name/i), 'Pat');
      await user.type(screen.getByLabelText(/last name/i), 'Morgan');
      await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
      await user.type(screen.getByLabelText(/^password$/i), 'password123');
      await user.click(screen.getByLabelText(/i agree to the/i));
      await user.click(screen.getByRole('button', { name: /create account/i }));

      expect(await screen.findByRole('heading', { name: /check your email/i })).toBeInTheDocument();
    }

    it('shows a Resend email button on the confirmation screen', async () => {
      const user = userEvent.setup();
      await reachConfirmationScreen(user);

      expect(screen.getByRole('button', { name: /resend email/i })).toBeInTheDocument();
    });

    it('does not promise an email for an existing address and links to account recovery', async () => {
      const user = userEvent.setup();
      await reachConfirmationScreen(user);

      expect(screen.getByText(/you may already have an account/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /reset password/i })).toHaveAttribute(
        'href',
        '/forgot-password'
      );
    });

    it('resends to the registered email when clicked', async () => {
      const user = userEvent.setup();
      mockResendConfirmationEmail.mockResolvedValue(undefined);
      await reachConfirmationScreen(user);

      await user.click(screen.getByRole('button', { name: /resend email/i }));

      expect(mockResendConfirmationEmail).toHaveBeenCalledWith('pat@example.com');
    });

    it('disables the button and shows a countdown after a successful resend', async () => {
      const user = userEvent.setup();
      mockResendConfirmationEmail.mockResolvedValue(undefined);
      await reachConfirmationScreen(user);

      await user.click(screen.getByRole('button', { name: /resend email/i }));

      const button = screen.getByRole('button', { name: /resend email in \d+s/i });
      expect(button).toBeDisabled();
    });

    it('requires a fresh Turnstile token for confirmation resend when configured', async () => {
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
      const user = userEvent.setup();
      mockSignUp.mockResolvedValue(undefined);
      mockResendConfirmationEmail.mockResolvedValue(undefined);

      render(
        <MemoryRouter>
          <SignUpPage />
        </MemoryRouter>
      );

      await user.type(screen.getByLabelText(/first name/i), 'Pat');
      await user.type(screen.getByLabelText(/last name/i), 'Morgan');
      await user.type(screen.getByLabelText(/email address/i), 'pat@example.com');
      await user.type(screen.getByLabelText(/^password$/i), 'password123');
      await user.click(screen.getByLabelText(/i agree to the/i));
      await user.click(screen.getByRole('button', { name: 'Complete security check' }));
      await user.click(screen.getByRole('button', { name: /create account/i }));

      expect(await screen.findByRole('heading', { name: /check your email/i })).toBeInTheDocument();
      const resend = screen.getByRole('button', { name: /resend email/i });
      expect(resend).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Complete security check' }));
      await user.click(resend);

      expect(mockResendConfirmationEmail).toHaveBeenCalledWith(
        'pat@example.com',
        'turnstile-token'
      );
    });
  });
});
