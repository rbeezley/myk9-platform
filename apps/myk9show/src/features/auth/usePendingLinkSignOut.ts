import { useEffect, useRef } from 'react';
import { ensureError } from '@myk9/core';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { readPersistedAccessToken } from '@/services/database/persistedAuthUserId';
import { tokenSessionId } from '@/features/step-up/stepUpToken';
import { clearPendingLink, isVerifyingLink, readPendingLink } from './pendingLinkSignIn';
import { isLinkStillOpen, SAVE_TIMEOUT_MS } from './verifiedPassword';

const CHECK_MS = 1000;

/**
 * Whether this device still holds that sign-in. Offline past the token's expiry, auth-js
 * answers null while the sign-in stays stored and usable, so read the stored one too.
 */
async function holdsSession(sessionId: string) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? readPersistedAccessToken();
  return tokenSessionId(token) === sessionId;
}

/**
 * Ends an emailed link's sign-in once its window passes with no password saved, on this
 * device only, so the next person at this computer does not get the account.
 */
export function usePendingLinkSignOut() {
  const { signOut } = useAuthContext();
  const busy = useRef(false);
  const loadedAt = useRef(Date.now());

  useEffect(() => {
    const check = async () => {
      const record = readPendingLink();
      if (busy.current || !record || isLinkStillOpen(record)) return;
      if (record.savingUntil !== undefined && Date.now() < record.savingUntil) return;
      // MYK9-3848: a new link is verified on the callback and replaces this one, so wait for
      // its answer (bounded from the app's load). Signing out there reloads the same link,
      // which keeps what it offers next.
      const onCallback = window.location.pathname === '/auth/callback';
      const waited = Math.abs(Date.now() - loadedAt.current);
      if (onCallback && isVerifyingLink() && waited < SAVE_TIMEOUT_MS) return;
      const returnTo = onCallback
        ? window.location.pathname + window.location.search
        : record.screen;
      busy.current = true;
      try {
        // Another sign-in has replaced the link's: it is not this record's to end.
        const stillWanted = () => holdsSession(record.sessionId);
        if (await stillWanted()) await signOut(returnTo, { thisDeviceOnly: true, stillWanted });
        clearPendingLink(record.sessionId);
      } catch (error) {
        logger.error('Sign-out after an expired link failed', 'auth', {}, ensureError(error));
      } finally {
        busy.current = false;
      }
    };
    // An interval against the clock: one long timeout can run late after the computer sleeps.
    const timer = window.setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    void check();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [signOut]);
}
