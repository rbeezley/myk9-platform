import type { Session } from '@supabase/supabase-js';
import { PasswordChangeError } from '@/features/step-up/passwordChange';
import { friendlyAuthError, MIN_PASSWORD_LENGTH, PASSWORD_TOO_SHORT } from '@/lib/authErrorCopy';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, CheckCircle, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePasswordChange } from '@/features/step-up/usePasswordChange';
import { FieldError, fieldErrorControlProps, useSubmitFieldErrors } from '@/components/forms';
import { PasswordNonceField } from '@/features/step-up/PasswordNonceField';
import { isFreshRecoverySession } from '@/features/step-up/stepUpToken';
import { getSignInReturnTo } from './SignInPage.helpers';

const ACCOUNT_CHANGED =
  'A different account is now signed in here, so nothing was changed. Open your email link again.';

/**
 * A new account has no password to step up with, so both on opening and on saving, the
 * session must be the verified account's and still fresh from its email.
 */
function mayChooseFirstPassword(session: Session | null, confirmedUserId: string | undefined) {
  return (
    confirmedUserId !== undefined &&
    session?.user.id === confirmedUserId &&
    isFreshRecoverySession(session.access_token)
  );
}

interface ResetPasswordPageProps {
  /** `/set-password`: a just-confirmed sign-up choosing its first password (MYK9-3770). */
  newAccount?: boolean;
}

const ResetPasswordPage = ({ newAccount = false }: ResetPasswordPageProps) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // `/set-password` belongs to the account the email link just verified, named by the
  // callback page. It is never "whoever is signed in": another tab can swap that.
  const confirmedUserId = (useLocation().state as { confirmedUserId?: string } | null)
    ?.confirmedUserId;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [sessionValid, setSessionValid] = useState<boolean | null>(null);
  // `/reset-password`: the account signed in when the form opened.
  const openedFor = useRef<string | undefined>(undefined);
  // MYK9-1208: step-up first, but a fresh recovery-link session already proves it is you.
  const passwordChange = usePasswordChange({ acceptRecoverySession: true });
  const errors: Record<string, string> = {};
  if (password.length < MIN_PASSWORD_LENGTH) errors['new-password'] = PASSWORD_TOO_SHORT;
  else if (!newAccount && password !== confirmPassword)
    errors['confirm-password'] = 'Passwords do not match.';
  const { shown, fail } = useSubmitFieldErrors(errors);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      openedFor.current = session?.user.id;
      setSessionValid(
        newAccount ? mayChooseFirstPassword(session, confirmedUserId) : Boolean(session)
      );
    });
  }, [newAccount, confirmedUserId]);

  if (sessionValid === null) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!sessionValid) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-background px-4">
        <div className="bg-card p-8 rounded-2xl shadow-xl w-full max-w-md text-center">
          <div className="flex justify-center mb-4">
            <div className="p-3 rounded-full bg-destructive/10 border border-destructive/20">
              <AlertTriangle className="h-8 w-8 text-destructive" />
            </div>
          </div>
          <h2 className="text-2xl font-bold mb-2">Link Expired</h2>
          <p className="text-muted-foreground mb-6">
            {newAccount
              ? "To choose your password, we'll email you a new link."
              : 'This link has expired. Please request a new password reset.'}
          </p>
          <Link to="/forgot-password" className="text-primary hover:underline font-medium">
            {newAccount ? 'Email me a link' : 'Request new reset link'}
          </Link>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-background px-4">
        <div className="bg-card p-8 rounded-2xl shadow-xl w-full max-w-md text-center">
          <div className="flex justify-center mb-4">
            <div className="p-3 rounded-full bg-green-500/10 border border-green-500/20">
              <CheckCircle className="h-8 w-8 text-green-500" />
            </div>
          </div>
          <h2 className="text-2xl font-bold mb-2">Password Updated</h2>
          <p className="text-muted-foreground mb-6">Your password has been updated successfully.</p>
          <Link to="/sign-in" className="text-primary hover:underline font-medium">
            &larr; Sign in with new password
          </Link>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (fail()) return;

    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      if (newAccount && !mayChooseFirstPassword(data.session, confirmedUserId)) {
        setSessionValid(false);
        return;
      }
      if (!newAccount && data.session?.user.id !== openedFor.current) {
        setError(ACCOUNT_CHANGED);
        return;
      }
      await passwordChange.submit(password);
      if (newAccount) navigate(getSignInReturnTo(searchParams), { replace: true });
      else setSuccess(true);
    } catch (err) {
      setError(
        err instanceof PasswordChangeError ? err.message : friendlyAuthError(err, 'changePassword')
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-background px-4">
      <div className="bg-card p-8 rounded-2xl shadow-xl w-full max-w-md">
        <div className="flex justify-center mb-4">
          <Link
            to="/"
            className="text-3xl font-bold text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-ring rounded transition"
          >
            myK9Show
          </Link>
        </div>
        <h2 className="text-2xl font-bold mb-2 text-center">
          {newAccount ? 'Choose your password' : 'Choose a new password'}
        </h2>
        <p className="text-muted-foreground text-center mb-6">
          {newAccount
            ? 'Your email is confirmed. Choose a password to finish your account.'
            : 'Enter your new password below.'}
        </p>
        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-4">
            <label className="block mb-1 font-medium" htmlFor="new-password">
              {newAccount ? 'Password' : 'New password'}
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400">
                <Lock size={18} />
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                id="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full p-2 pl-10 pr-10 border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring bg-background text-foreground"
                required
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                {...fieldErrorControlProps('new-password', shown['new-password'])}
              />
              <button
                type="button"
                onClick={() => setShowPassword(prev => !prev)}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                tabIndex={newAccount ? 0 : -1}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <FieldError field="new-password" message={shown['new-password']} />
            {newAccount && (
              <p className="mt-1 text-sm text-foreground">
                At least {MIN_PASSWORD_LENGTH} characters
              </p>
            )}
          </div>
          {/* One field for a new account, as sign-up had (MYK9-1799). */}
          {!newAccount && (
            <div className="mb-6">
              <label className="block mb-1 font-medium" htmlFor="confirm-password">
                Confirm password
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400">
                  <Lock size={18} />
                </span>
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  id="confirm-password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  className="w-full p-2 pl-10 pr-10 border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring bg-background text-foreground"
                  required
                  {...fieldErrorControlProps('confirm-password', shown['confirm-password'])}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(prev => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                  tabIndex={-1}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                >
                  {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <FieldError field="confirm-password" message={shown['confirm-password']} />
            </div>
          )}
          {passwordChange.needsCode && (
            <div className="mb-4">
              <PasswordNonceField value={passwordChange.code} onChange={passwordChange.setCode} />
            </div>
          )}
          {error && <div className="text-destructive mb-4 text-center">{error}</div>}
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-primary text-primary-foreground py-2 px-4 rounded-md hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {loading ? 'Saving...' : newAccount ? 'Save password' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default ResetPasswordPage;
