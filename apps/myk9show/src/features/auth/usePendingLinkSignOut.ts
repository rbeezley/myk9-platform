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

const LINK_CALLBACK = '/auth/callback';
const onLinkCallback = () => window.location.pathname === LINK_CALLBACK;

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
  // MYK9-3848: an app load on the callback is someone opening a new link.
  const load = useRef({ at: Date.now(), newLink: onLinkCallback() });

  useEffect(() => {
    const check = async () => {
      const record = readPendingLink();
      if (busy.current || !record || isLinkStillOpen(record)) return;
      if (record.savingUntil !== undefined && Date.now() < record.savingUntil) return;
      // Let that link verify and replace this one first. Bounded, because a link that
      // fails leaves the page where it is.
      const { at, newLink } = load.current;
      if (onLinkCallback() && Math.abs(Date.now() - at) < SAVE_TIMEOUT_MS) return;
      // It failed and they moved on: end the old sign-in where they chose to go.
      const movedOn = newLink && !onLinkCallback() && !isLinkStillOpen(record, at);
      const returnTo = movedOn ? window.location.pathname + window.location.search : record.screen;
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
