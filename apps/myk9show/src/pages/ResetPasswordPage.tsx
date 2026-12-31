import {
  friendlyAuthError,
  MIN_PASSWORD_LENGTH,
  PASSWORD_TOO_SHORT,
  type AuthFailure,
} from '@/lib/authErrorCopy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, CheckCircle, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  isLinkStillOpen,
  setVerifiedPassword,
  type VerifiedLink,
} from '@/features/auth/verifiedPassword';
import { useAuthContext } from '@/hooks/useAuthContext';
import { readPersistedAccessToken } from '@/services/database/persistedAuthUserId';
import { logger } from '@/services/LoggingService';
import { ensureError } from '@myk9/core';
import { FieldError, fieldErrorControlProps, useSubmitFieldErrors } from '@/components/forms';
import { tokenSessionId } from '@/features/step-up/stepUpToken';
import { getSignInReturnTo } from './SignInPage.helpers';

const PASSWORD_RULE_ID = 'password-rule';
const EXPIRY_CHECK_MS = 1000;

/**
 * This page belongs to one sign-in: the one the emailed link created, named by the callback
 * page. Not "whoever is signed in", and not a later sign-in by the same account.
 */
function isLinkSession(token: string | undefined, verifiedSessionId: string | undefined) {
  return verifiedSessionId !== undefined && tokenSessionId(token) === verifiedSessionId;
}

/**
 * That sign-in's token while it is still the current one. The save uses the returned token,
 * never the shared session, so a sign-in that lands after this check cannot redirect it.
 */
async function verifiedToken(verifiedSessionId: string | undefined) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token !== undefined && isLinkSession(token, verifiedSessionId) ? token : null;
}

/**
 * Whether this device still holds that sign-in. Offline past the token's expiry, auth-js
 * answers null while the sign-in stays stored and usable, so read the stored one too.
 */
async function holdsLinkSession(verifiedSessionId: string | undefined) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? readPersistedAccessToken();
  return isLinkSession(token, verifiedSessionId);
}

interface ResetPasswordPageProps {
  /** `/set-password`: a just-confirmed sign-up choosing its first password (MYK9-3770). */
  newAccount?: boolean;
}

const ResetPasswordPage = ({ newAccount = false }: ResetPasswordPageProps) => {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const { signOut } = useAuthContext();
  const [searchParams] = useSearchParams();
  const link = (state ?? {}) as VerifiedLink;
  const { verifiedSessionId, verifiedAt } = link;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [otherAccount, setOtherAccount] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  // The verified sign-in's own token; null when this page may not set a password.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [ranOut, setRanOut] = useState(false);
  const saved = useRef(false);
  const errors: Record<string, string> = {};
  if (password.length < MIN_PASSWORD_LENGTH) errors['new-password'] = PASSWORD_TOO_SHORT;
  else if (!newAccount && password !== confirmPassword)
    errors['confirm-password'] = 'Passwords do not match.';
  const { shown, fail } = useSubmitFieldErrors(errors);

  useEffect(() => {
    verifiedToken(verifiedSessionId).then(found => {
      const open = isLinkStillOpen({ verifiedAt });
      setToken(open ? found : null);
      if (!open) setRanOut(true);
    });
  }, [verifiedSessionId, verifiedAt]);

  // MYK9-3836: time ran out before a password was saved, so the link's sign-in ends too, or
  // the next person at this computer has the account. Only that sign-in, only on this device.
  // The reload lands here without link state, which reads "Link Expired".
  useEffect(() => {
    if (!ranOut || saved.current) return;
    holdsLinkSession(verifiedSessionId)
      .then(held => (held ? signOut(pathname, { thisDeviceOnly: true }) : undefined))
      .catch(error =>
        logger.error('Sign-out after an expired link failed', 'auth', {}, ensureError(error))
      );
  }, [ranOut, verifiedSessionId, signOut, pathname]);

  const maskTyped = useCallback(() => {
    setShowPassword(false);
    setShowConfirmPassword(false);
  }, []);
  const dropTyped = useCallback(() => {
    setPassword('');
    setConfirmPassword('');
    maskTyped();
  }, [maskTyped]);

  // MYK9-3785: past the window, what was typed cannot be revealed or saved. A save already
  // under way reports its own result, so the form closes only once none is.
  const closeIfExpired = useCallback(() => {
    if (isLinkStillOpen({ verifiedAt })) return false;
    dropTyped();
    if (!loading) {
      setToken(null);
      setRanOut(true);
    }
    return true;
  }, [verifiedAt, loading, dropTyped]);

  // An interval against the clock: one long timeout can run late after the computer sleeps.
  useEffect(() => {
    const timer = window.setInterval(closeIfExpired, EXPIRY_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [closeIfExpired]);

  // A hidden or sleeping page may run no timer: leave nothing readable on it, and check
  // the clock the moment it is back.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') maskTyped();
      else closeIfExpired();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [closeIfExpired, maskTyped]);

  // Another tab signing in or out ends this form at once, so what was typed here cannot
  // be revealed or saved by whoever is at the computer now.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (isLinkSession(session?.access_token, verifiedSessionId)) return;
      dropTyped();
      setToken(null);
    });
    return () => data.subscription.unsubscribe();
  }, [verifiedSessionId, dropTyped]);

  if (token === undefined) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <p className="text-muted-foreground">Loading...</p>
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
          <p className="text-muted-foreground mb-6">
            {otherAccount
              ? 'Your password is saved. A different account is now signed in on this computer, so sign out of it before you sign in.'
              : 'Your password has been updated successfully.'}
          </p>
          <Link to="/sign-in" className="text-primary hover:underline font-medium">
            &larr; Sign in with new password
          </Link>
        </div>
      </div>
    );
  }

  if (token === null) {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (fail()) return;

    setLoading(true);
    try {
      // Sat too long, or someone else signed in: a new link, not a password change.
      const open = isLinkStillOpen(link);
      if (!open || (await verifiedToken(verifiedSessionId)) === null) {
        setToken(null);
        if (!open) setRanOut(true);
        return;
      }
      await setVerifiedPassword(token, password);
      saved.current = true;
      // Another tab may have signed someone else in: never carry her into their account.
      const { data } = await supabase.auth.getSession();
      const stillHers = isLinkSession(data.session?.access_token, verifiedSessionId);
      if (newAccount && stillHers) navigate(getSignInReturnTo(searchParams), { replace: true });
      else {
        setOtherAccount(data.session !== null && !stillHers);
        setSuccess(true);
        // Forget the link: a reload or Back must not time out a sign-in that finished.
        navigate(pathname, { replace: true, state: null });
      }
    } catch (err) {
      // The server's own "too long ago": retrying cannot satisfy it, only a new link can.
      if ((err as AuthFailure).code === 'reauthentication_needed') {
        setToken(null);
        setRanOut(true);
      } else setError(friendlyAuthError(err, 'changePassword'));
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
                {...fieldErrorControlProps(
                  'new-password',
                  shown['new-password'],
                  newAccount ? PASSWORD_RULE_ID : undefined
                )}
              />
              <button
                type="button"
                onClick={() => {
                  if (!closeIfExpired()) setShowPassword(prev => !prev);
                }}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                tabIndex={newAccount ? 0 : -1}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <FieldError field="new-password" message={shown['new-password']} />
            {newAccount && (
              <p id={PASSWORD_RULE_ID} className="mt-1 text-sm text-foreground">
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
                  onClick={() => {
                    if (!closeIfExpired()) setShowConfirmPassword(prev => !prev);
                  }}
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
