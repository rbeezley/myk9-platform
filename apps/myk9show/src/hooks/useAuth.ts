import type { SignOutOptions } from '@/context/authContextTypes';
import { clearAllRbacWarmTokens } from '@/context/rbacWarmToken';
import { clearLegacyClubOnboardingDrafts } from '@/components/landing/lifecycle/legacyClubDraftCleanup';
import { useEffect, useState, useCallback } from 'react';
import { AuthTimeoutError } from '@/lib/authErrorCopy';
import { changePassword } from '@/features/step-up/passwordChange';
import { supabase } from '../lib/supabase';
import { throwawayPassword } from './throwawayPassword';
import { rbacService } from '@/services/rbac/RBACService';
import { captureAuthEmailRequestFailure } from '@/services/observability/sentry';
import { clearAppearanceCache } from '@/context/themeClasses';
import { clearOwnerNameCache } from '@/services/database/dogs/ownerNameCache';
import { clearJudgeListCopy } from '@/features/judges/judgeListDeviceCopy';
import { clearShowWaiverCopies } from '@/features/waivers/knownShowWaivers';
import { replicatedClassesTable } from '@/services/replication';
import {
  deleteDevicePushRow,
  dropSignedOutDevicePush,
} from '@/services/notifications/releaseDevicePush';
import { ringsideClaimMatchesUser } from '@/features/at-show/ringsideClaimCache';
import { useRingsideGrantStore } from '@/store/ringsideGrantStore';
import { bumpSignOutGeneration, setRedactionPending } from '@/store/userStoreContactRedaction';
import { markShowDraftSignedOut, signedInAccountId } from '@/store/showDraftCleanup';
import type { Session, User } from '@supabase/supabase-js';
import {
  isBrowserOffline,
  isNetworkClassAuthError,
  readPersistedAuthUser,
  resolveGetSessionUser,
  resolveSessionUser,
} from './authSessionUser';

/**
 * Custom authentication hook that provides user authentication state and methods
 * @returns {Object} Authentication context with user state and auth methods
 * @property {User | null} user - The currently authenticated user or null if not authenticated
 * @property {boolean} loading - Indicates if authentication state is being checked
 * @property {Function} signIn - Method to sign in a user with email and password
 * @property {Function} signUp - Method to register a new user
 * @property {Function} resendConfirmationEmail - Method to resend the sign-up confirmation email
 * @property {Function} signOut - Method to sign out the current user
 * @property {Function} resetPassword - Method to send a password reset email
 * @property {Function} updatePassword - Method to update user's password
 * @property {Function} updateProfile - Method to update user's profile information
 */

const SIGN_IN_TIMEOUT_MS = 15_000;

/** A failure must not block sign-out; the wizard finishes a missed cleanup (MYK9-3556). */
function clearShowDraft(): Promise<void> {
  return import('@/store/wizardStore.owner')
    .then(m => m.clearWizardDraft())
    .catch(error => console.error('Could not clear the unfinished show draft:', error));
}

function buildAuthCallbackUrl(redirectTo?: string): string {
  const callbackUrl = new URL('/auth/callback', window.location.origin);
  if (redirectTo) callbackUrl.searchParams.set('redirectTo', redirectTo);
  return callbackUrl.toString();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => reject(new AuthTimeoutError(message)), timeoutMs);
    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timeoutId));
  });
}

/**
 * Creates people + exhibitor_profiles records for first-time OAuth users.
 * Extracted from onAuthStateChange so it runs in the background without blocking signOut.
 */
async function createOAuthPeopleRecord(userId: string, sessionUser: User) {
  const { data: existing } = await supabase
    .from('people')
    .select('id')
    .eq('auth_user_id', userId)
    .maybeSingle();

  // Re-fetch user to ensure metadata is fully hydrated
  const {
    data: { user: freshUser },
  } = await supabase.auth.getUser();
  const meta = freshUser?.user_metadata ?? sessionUser.user_metadata ?? {};

  const fullName: string = meta.full_name || meta.name || '';
  const firstName: string = meta.given_name || fullName.split(' ')[0] || 'First';
  const lastName: string = meta.family_name || fullName.split(' ').slice(1).join(' ') || 'Name';

  let personId = existing?.id ?? null;
  if (!personId) {
    const { data: newPerson, error: insertError } = await supabase
      .from('people')
      .insert([
        {
          first_name: firstName,
          last_name: lastName,
          email: freshUser?.email ?? sessionUser.email ?? null,
          auth_user_id: userId,
          agreed_to_tos_at: new Date().toISOString(),
        },
      ])
      .select('id')
      .single();

    if (insertError) {
      console.error('Failed to create people record for OAuth user:', insertError);
      return;
    }
    personId = newPerson?.id ?? null;
  }

  if (personId && !existing) {
    // Assign default exhibitor role via RBAC service (handles dedup + reactivation)
    try {
      await rbacService.ensureUserHasRole(personId, 'exhibitor');
    } catch (err) {
      console.error('Failed to assign exhibitor role for OAuth user (non-blocking):', err);
    }

    const { error: profileError } = await supabase.from('exhibitor_profiles').insert({
      person_id: personId,
      auth_user_id: userId,
    });

    if (profileError) {
      console.error('Failed to create exhibitor profile for OAuth user:', profileError);
    }
  }
}

/**
 * The saved-session fallback for the user already shown keeps that object (MYK9-2814): the offline
 * start shows it at once, and the late auth-js answer re-reads the same stored user, which must
 * not count as a new identity. A live session's user always replaces it.
 */
function keepSavedUser(prev: User | null, session: Session | null, next: User | null) {
  return !session?.user && prev && next && prev.id === next.id ? prev : next;
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Back online: nudge auth-js to resolve the session now so a valid one
    // confirms promptly (MYK9-834). A null may just be the refresh failing on
    // the network, so it is ignored; SIGNED_OUT is the definitive signal.
    const onReconnect = () => {
      supabase.auth
        .getSession()
        .then(({ data: { session } }) => {
          const user = session && resolveSessionUser('GET_SESSION', session);
          if (user) setUser(prev => (prev?.id === user.id ? prev : user));
        })
        .catch(() => undefined);
    };
    window.addEventListener('online', onReconnect);

    let authEventReceived = false;
    let disposed = false;
    // MYK9-3556: a sign-out event has no session, so remember whose it was.
    let sessionUserId = signedInAccountId();
    // MYK9-2814: reopened offline past the token's expiry, auth-js spends ~25 s retrying the
    // refresh (200 ms doubling backoff) before getSession() or INITIAL_SESSION answer, and the
    // app sat on a skeleton the whole time. Known offline, that wait can only end in the saved
    // session's user (MYK9-1992), so take it now. The listeners below still run: a session that
    // auth-js later confirms, refreshes or signs out replaces this answer.
    const offlineUser = isBrowserOffline() ? readPersistedAuthUser() : null;
    if (offlineUser) {
      setUser(offlineUser);
      setLoading(false);
    }
    // Get initial session
    supabase.auth
      .getSession()
      .then(({ data: { session }, error }) => {
        if (disposed || authEventReceived) return;
        // A null here may only be a refresh that failed offline (MYK9-1992).
        setUser(prev => keepSavedUser(prev, session, resolveGetSessionUser(session, error)));
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (disposed || authEventReceived) return;
        if (isNetworkClassAuthError(error)) {
          setUser(prev => keepSavedUser(prev, null, resolveSessionUser('GET_SESSION', null)));
        }
        setLoading(false);
      });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      sessionUserId = session?.user?.id ?? sessionUserId;
      // MYK9-2547: drafts the previous release left behind hold contact details.
      clearLegacyClubOnboardingDrafts();
      // Only SIGNED_OUT is a verdict; a null INITIAL_SESSION is an unresolved refresh (MYK9-1992).
      const nextUser = resolveSessionUser(_event, session);
      setUser(prev => keepSavedUser(prev, session, nextUser));
      setLoading(false);

      // Create people + exhibitor_profiles for first-time OAuth users
      // Run in background (not awaited) so signOut doesn't hang
      if (_event === 'SIGNED_IN' && session?.user) {
        // Anonymous (passcode ringside) sessions have no `provider`, so the
        // `!== 'email'` heuristic misclassifies them as OAuth and tries to INSERT
        // a people row — which the trigger intentionally no longer creates
        // (migration 20260625000000) and which 409s on the unique email. Anon
        // users are not people/exhibitors; skip them.
        const isAnonymous = session.user.is_anonymous === true;
        const isOAuth = !isAnonymous && session.user.app_metadata?.provider !== 'email';
        if (isOAuth) {
          createOAuthPeopleRecord(session.user.id, session.user).catch(err => {
            console.error('Error creating people record for OAuth user:', err);
          });
        }
      }

      // MYK9-3545: an expired or revoked session turns push off at once.
      if (_event === 'SIGNED_OUT') void dropSignedOutDevicePush();

      // Clear the cached per-user appearance preferences on ANY sign-out —
      // explicit signOut, suspension-forced, session expiry, or another tab —
      // so the next user on a shared browser doesn't inherit them.
      //
      // SIGNED_IN also fires when auth-js reaffirms the existing session on
      // refocus. Preserve only a claim bound to that confirmed identity; a
      // different account or an unbound legacy claim must be invalidated.
      if (_event === 'SIGNED_OUT') {
        clearAppearanceCache();
        clearOwnerNameCache();
        clearJudgeListCopy();
        clearShowWaiverCopies();
        // MYK9-2255: phone, email and address leave the saved people; names stay.
        // The marker and generation are set synchronously from a light static module, so a
        // failed chunk load (a deploy mid-session, an uncached offline chunk) still leaves
        // the next start to strip, and a directory load in flight cannot write contacts back.
        // Only the store and the strip stay dynamic: the people store is lazily loaded.
        setRedactionPending();
        bumpSignOutGeneration();
        void import('@/services/database/users/signOutPeopleRedaction')
          .then(m => m.redactPeopleContactsOnDevice())
          .catch(error => console.error('Could not remove saved contact details:', error));
        // MYK9-3511: every sign-out, including an expired session or another tab's.
        if (sessionUserId) markShowDraftSignedOut(sessionUserId);
        void clearShowDraft();
        clearAllRbacWarmTokens();
        useRingsideGrantStore.getState().clearGrant();
      }
      if (
        _event === 'SIGNED_IN' &&
        (!session?.user?.id ||
          (!ringsideClaimMatchesUser(session.user.id) &&
            useRingsideGrantStore.getState().activeGrant?.authUserId !== session.user.id))
      ) {
        useRingsideGrantStore.getState().clearGrant();
      }
    });

    return () => {
      disposed = true;
      window.removeEventListener('online', onReconnect);
      subscription.unsubscribe();
    };
  }, []);

  /**
   * Registers a new user by email. The password is chosen on /set-password, after the
   * address is confirmed (MYK9-3770).
   * @param {string} email - User's email address
   * @param {Object} metadata - Additional user metadata
   * @throws {AuthError} If registration fails
   */
  const signUp = useCallback(
    async (
      email: string,
      metadata?: { firstName?: string; lastName?: string },
      captchaToken?: string,
      redirectTo?: string
    ) => {
      const { error } = await supabase.auth.signUp({
        email,
        password: throwawayPassword(),
        options: {
          data: {
            first_name: metadata?.firstName || 'First',
            last_name: metadata?.lastName || 'Name',
          },
          ...(captchaToken ? { captchaToken } : {}),
          ...(redirectTo ? { emailRedirectTo: buildAuthCallbackUrl(redirectTo) } : {}),
        },
      });

      if (error) {
        captureAuthEmailRequestFailure(error, 'signup');
        throw error;
      }
      // people record, exhibitor_profiles, and exhibitor role are created by the
      // on_auth_user_created DB trigger (handle_new_user, migration 165), which
      // runs with SECURITY DEFINER before any client session exists.
    },
    []
  );

  /**
   * Resends the sign-up confirmation email to an account that registered but
   * has not yet confirmed. Routes through the same Supabase Send Email Hook as
   * the original signUp, so the email is identical to the one sent at
   * registration. No-op for already-confirmed accounts (Supabase returns an
   * error, which surfaces to the caller). Subject to Supabase's email rate limit.
   * @param {string} email - The address that registered but hasn't confirmed
   * @throws {AuthError} If the resend fails (e.g. rate-limited or unknown email)
   */
  const resendConfirmationEmail = useCallback(
    async (email: string, captchaToken?: string, redirectTo?: string) => {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
        ...((captchaToken || redirectTo) && {
          options: {
            ...(captchaToken ? { captchaToken } : {}),
            ...(redirectTo ? { emailRedirectTo: buildAuthCallbackUrl(redirectTo) } : {}),
          },
        }),
      });
      if (error) {
        captureAuthEmailRequestFailure(error, 'resend');
        throw error;
      }
    },
    []
  );

  /**
   * Signs in a user with email and password
   * @param {string} email - User's email address
   * @param {string} password - User's password
   * @throws {AuthError} If authentication fails
   */
  const signIn = useCallback(async (email: string, password: string, captchaToken?: string) => {
    setLoading(true);

    try {
      const { error } = await withTimeout(
        supabase.auth.signInWithPassword({
          email,
          password,
          ...(captchaToken ? { options: { captchaToken } } : {}),
        }),
        SIGN_IN_TIMEOUT_MS,
        'Sign-in request timed out. Check your connection and try again.'
      );

      if (error) {
        throw error;
      }
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Starts an OAuth sign-in through the shared /auth/callback route
   * @throws {AuthError} If OAuth initiation fails
   */
  const signInWithOAuthProvider = useCallback(
    async (provider: 'google' | 'apple', redirectTo?: string) => {
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (redirectTo) {
        callbackUrl.searchParams.set('redirectTo', redirectTo);
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: callbackUrl.toString(),
        },
      });
      if (error) throw error;
    },
    []
  );

  /**
   * Signs in a user with Google OAuth
   * @throws {AuthError} If OAuth initiation fails
   */
  const signInWithGoogle = useCallback(
    (redirectTo?: string) => signInWithOAuthProvider('google', redirectTo),
    [signInWithOAuthProvider]
  );

  /**
   * Signs in a user with Sign in with Apple
   * @throws {AuthError} If OAuth initiation fails
   */
  const signInWithApple = useCallback(
    (redirectTo?: string) => signInWithOAuthProvider('apple', redirectTo),
    [signInWithOAuthProvider]
  );

  /**
   * Signs out the current user
   * @throws {AuthError} If sign out fails
   */
  const signOut = useCallback(async (returnTo?: string, options?: SignOutOptions) => {
    // MYK9-3447: first, because deleting this device's row needs the session.
    await deleteDevicePushRow();
    if (options?.stillWanted && !(await options.stillWanted())) return;
    // The default scope is global: it also ends this account's sessions on other devices.
    const { error: firstError } = options?.thisDeviceOnly
      ? await supabase.auth.signOut({ scope: 'local' })
      : await supabase.auth.signOut();
    if (firstError) {
      // supabase-js 2.119+ keeps the session when the server request fails (offline, 5xx).
      // Signing out must still sign this device out; `local` drops the session first, then
      // its own revoke request can fail the same way. Only a session still held here is fatal.
      const { error: localError } = await supabase.auth.signOut({ scope: 'local' });
      if (localError) {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          throw localError;
        }
      }
    }
    await dropSignedOutDevicePush();
    await replicatedClassesTable.clearCachedHideCounts();
    // Awaited here too: the navigation below can beat the SIGNED_OUT listener.
    await clearShowDraft();
    // The next user on this browser must not inherit this one's preferences.
    clearAppearanceCache();
    // Before the navigation: the unload may beat the hook's own effects.
    clearAllRbacWarmTokens();
    // `signOut` is also used as a click handler, so only a string is a return target.
    window.location.href =
      typeof returnTo === 'string' && /^\/(?![/\\])/.test(returnTo) ? returnTo : '/';
  }, []);

  /**
   * Sends a password reset email to the specified email address
   * @param {string} email - The email address to send the reset link to
   * @throws {AuthError} If the operation fails
   */
  const resetPassword = useCallback(async (email: string, captchaToken?: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback`,
      ...(captchaToken ? { captchaToken } : {}),
    });
    if (error) {
      throw error;
    }
  }, []);

  /**
   * Updates the user's password
   * @param {string} newPassword - The new password
   * @throws {AuthError} If the operation fails
   */
  const updatePassword = useCallback(async (newPassword: string, nonce?: string) => {
    // MYK9-1208: asks for a fresh password confirmation first; see passwordChange.ts.
    await changePassword(newPassword, nonce ? { nonce } : {});
  }, []);

  /**
   * Updates the user's profile information
   * @param {Object} updates - The profile updates to apply
   * @param {string} [updates.email] - New email address
   * @param {string} [updates.password] - New password
   * @param {Object} [updates.data] - Additional user metadata
   * @throws {AuthError} If the operation fails
   */
  const updateProfile = useCallback(
    async (updates: { email?: string; password?: string; data?: Record<string, unknown> }) => {
      const { error } = await supabase.auth.updateUser(updates);
      if (error) {
        throw error;
      }
    },
    []
  );

  return {
    user,
    loading,
    signUp,
    resendConfirmationEmail,
    signIn,
    signInWithGoogle,
    signInWithApple,
    signOut,
    resetPassword,
    updatePassword,
    updateProfile,
  };
}
