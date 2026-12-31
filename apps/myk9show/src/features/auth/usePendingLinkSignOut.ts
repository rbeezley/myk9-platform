import { useEffect, useRef } from 'react';
import { ensureError } from '@myk9/core';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { readPersistedAccessToken } from '@/services/database/persistedAuthUserId';
import { tokenSessionId } from '@/features/step-up/stepUpToken';
import { clearPendingLink, readPendingLink } from './pendingLinkSignIn';
import { isLinkStillOpen, SAVE_TIMEOUT_MS } from './verifiedPassword';

const CHECK_MS = 1000;

/**
 * MYK9-3848: a new link opened in this browser loads here and must be verified before the
 * old one is ended, or ending it takes the page away first. Bounded from the app's load,
 * because a link that fails leaves the page where it is.
 */
const isVerifyingLink = (loadedAt: number) =>
  window.location.pathname === '/auth/callback' &&
  Math.abs(Date.now() - loadedAt) < SAVE_TIMEOUT_MS;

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
      if (isVerifyingLink(loadedAt.current)) return;
      busy.current = true;
      try {
        // Another sign-in has replaced the link's: it is not this record's to end.
        const stillWanted = () => holdsSession(record.sessionId);
        if (await stillWanted())
          await signOut(record.screen, { thisDeviceOnly: true, stillWanted });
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
