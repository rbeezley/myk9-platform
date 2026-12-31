import { useEffect, useMemo, useRef, useState } from 'react';
import { tokenSessionId } from '@/features/step-up/stepUpToken';
import { readPendingLink, startPendingLink } from '@/features/auth/pendingLinkSignIn';
import { isLinkStillOpen } from '@/features/auth/verifiedPassword';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import {
  buildSignInPathForRedirect,
  buildSignUpPathForRedirect,
  consumePersistedSignInRedirect,
  getSignInReturnTo,
} from './SignInPage.helpers';

const EXPIRED_LINK_MESSAGE = 'This link may have expired. Please request a new one.';

const AuthCallbackPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const hasNavigatedAfterOAuth = useRef(false);

  const params = useMemo(() => {
    const tokenHash = searchParams.get('token_hash');
    const type = searchParams.get('type') as 'signup' | 'recovery' | 'magiclink' | 'invite' | null;
    return tokenHash && type ? { tokenHash, type } : null;
  }, [searchParams]);
  const redirectTarget = useMemo(() => getSignInReturnTo(searchParams), [searchParams]);
  const oauthRedirectTarget = useMemo(
    () => (searchParams.has('redirectTo') || searchParams.has('returnTo') ? redirectTarget : null),
    [redirectTarget, searchParams]
  );
  // MYK9-3770: a confirmed sign-up has no password yet, so it chooses one first.
  const setPasswordPath = useMemo(
    () =>
      searchParams.has('redirectTo') || searchParams.has('returnTo')
        ? `/set-password?redirectTo=${encodeURIComponent(redirectTarget)}`
        : '/set-password',
    [redirectTarget, searchParams]
  );
  const signInPath = useMemo(
    () =>
      searchParams.has('redirectTo') || searchParams.has('returnTo')
        ? buildSignInPathForRedirect(redirectTarget)
        : '/sign-in',
    [redirectTarget, searchParams]
  );

  // Where "Send a new link" goes. An unconfirmed signup resends
  // from the sign-up page in resend-only mode (email plus captcha live there).
  // Recovery, invite and magiclink all get a password-reset email: an invited
  // account has no password, and the app has no magic-link sign-in.
  const newLinkPath = useMemo(() => {
    if (params?.type !== 'signup') return '/forgot-password';
    return searchParams.has('redirectTo') || searchParams.has('returnTo')
      ? `${buildSignUpPathForRedirect(redirectTarget)}&resend=1`
      : '/sign-up?resend=1';
  }, [params, redirectTarget, searchParams]);
  const expiredLink = error === EXPIRED_LINK_MESSAGE;

  // Handle OTP verification (email confirm, password reset)
  useEffect(() => {
    if (!params) return;

    supabase.auth
      .verifyOtp({ token_hash: params.tokenHash, type: params.type })
      .then(({ data, error: verifyError }) => {
        if (verifyError) {
          // MYK9-3848: an earlier link that ran out unused is still to be signed out, and
          // the sign-out waits while this route is showing. Go to its screen, which says so.
          const earlier = readPendingLink();
          if (earlier && !isLinkStillOpen(earlier)) {
            navigate(earlier.screen, { replace: true });
            return;
          }
          setError(EXPIRED_LINK_MESSAGE);
          return;
        }
        // `invite` belongs with `recovery`, not with the general case: an
        // admin-invited account (MYK9-131) has NO password. Falling through to
        // redirectTarget would sign them in once and strand them — they could
        // never sign in again after that session expired, despite the
        // invitation email telling them to choose a password.
        // The password screens act only for the sign-in this link just created.
        const state = {
          verifiedSessionId: tokenSessionId(data.session?.access_token) ?? undefined,
          verifiedAt: Date.now(),
        };
        // Recorded outside any screen, so leaving the password screen does not keep it
        // signed in past its window (MYK9-3840).
        const { verifiedSessionId: sessionId, verifiedAt } = state;
        if (sessionId && params.type !== 'magiclink') {
          const screen = params.type === 'signup' ? '/set-password' : '/reset-password';
          startPendingLink({ sessionId, verifiedAt, screen });
        }
        if (params.type === 'recovery' || params.type === 'invite') {
          navigate('/reset-password', { replace: true, state });
        } else if (params.type === 'signup') {
          navigate(setPasswordPath, { replace: true, state });
        } else {
          navigate(redirectTarget, { replace: true });
        }
      });
  }, [params, navigate, redirectTarget, setPasswordPath]);

  // Handle OAuth redirect (no OTP params — session is picked up by onAuthStateChange)
  useEffect(() => {
    if (params) return; // OTP flow handles its own navigation

    const navigateAfterOAuth = () => {
      if (hasNavigatedAfterOAuth.current) return;
      hasNavigatedAfterOAuth.current = true;
      navigate(oauthRedirectTarget ?? consumePersistedSignInRedirect() ?? '/', { replace: true });
    };

    // Check if user is already authenticated (OAuth session was picked up)
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        navigateAfterOAuth();
      }
    });

    // Listen for auth state changes (OAuth callback may still be processing)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        navigateAfterOAuth();
      }
    });

    // Timeout: if no auth event after 10 seconds, show error
    const timeout = setTimeout(() => {
      setError('Signing in took too long. Go back and try again.');
    }, 10000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, [params, navigate, oauthRedirectTarget]);

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-background px-4">
        <div className="bg-card p-8 rounded-2xl shadow-xl w-full max-w-md text-center">
          <div className="flex justify-center mb-4">
            <div className="p-3 rounded-full bg-destructive/10 border border-destructive/20">
              <AlertTriangle className="h-8 w-8 text-destructive" />
            </div>
          </div>
          <h2 className="text-2xl font-bold mb-2">We could not sign you in</h2>
          <p className="text-muted-foreground mb-6">{error}</p>
          {expiredLink && (
            <div className="mb-6 space-y-2">
              <Button asChild className="min-h-[44px] w-full">
                <Link to={newLinkPath}>Send a new link</Link>
              </Button>
              <p className="text-sm text-muted-foreground">
                {params?.type === 'signup'
                  ? "Enter your email again and we'll send a new confirmation link."
                  : "Enter your email and we'll send you an email to set a password."}
              </p>
              {params?.type === 'signup' && (
                <p className="text-sm text-muted-foreground">
                  Already confirmed but never chose a password?{' '}
                  <Link to="/forgot-password" className="text-primary hover:underline font-medium">
                    Get a password link
                  </Link>
                </p>
              )}
            </div>
          )}
          <Link to={signInPath} className="text-primary hover:underline font-medium">
            &larr; Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label="Verifying your email"
      className="flex min-h-screen items-center justify-center bg-background px-4"
    >
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-8 shadow-xl">
        <Skeleton className="mx-auto h-12 w-12 rounded-full" />
        <Skeleton className="mx-auto h-6 w-48" />
        <Skeleton className="mx-auto h-4 w-64 max-w-full" />
      </div>
    </div>
  );
};

export default AuthCallbackPage;
