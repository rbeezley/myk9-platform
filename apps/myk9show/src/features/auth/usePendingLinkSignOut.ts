import { useEffect, useRef, useState } from 'react';
import { ensureError } from '@myk9/core';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { readPersistedAccessToken } from '@/services/database/persistedAuthUserId';
import { tokenSessionId } from '@/features/step-up/stepUpToken';
import { clearPendingLink, readPendingLink } from './pendingLinkSignIn';
import { isLinkStillOpen } from './verifiedPassword';

const CHECK_MS = 1000;

/**
 * Whether this device still holds that sign-in, another one, or none that can be read.
 * Offline past the token's expiry, auth-js answers null while the sign-in stays stored and
 * usable, so read the stored one too; where storage is blocked, even that is missing.
 */
async function heldSession(sessionId: string) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? readPersistedAccessToken();
  if (token === undefined) return 'unreadable';
  return tokenSessionId(token) === sessionId ? 'link' : 'other';
}

/**
 * Ends an emailed link's sign-in once its window passes with no password saved, on this
 * device only, so the next person at this computer does not get the account. True while
 * that sign-in is being ended.
 */
export function usePendingLinkSignOut() {
  const { signOut } = useAuthContext();
  const busy = useRef(false);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    const check = async () => {
      const record = readPendingLink();
      if (busy.current || !record || isLinkStillOpen(record)) return;
      if (record.savingUntil !== undefined && Date.now() < record.savingUntil) return;
      busy.current = true;
      try {
        // Asked of storage first, which answers at once, so the app leaves the screen now.
        if (tokenSessionId(readPersistedAccessToken()) === record.sessionId) setEnding(true);
        const held = await heldSession(record.sessionId);
        if (held !== 'link') {
          setEnding(false);
          // Another sign-in has replaced the link's: not this record's to end. Unreadable
          // is not "gone", so that record stays until the sign-in can be read.
          if (held === 'other') clearPendingLink(record.sessionId);
          return;
        }
        setEnding(true);
        let withdrawn = false;
        const stillWanted = async () => {
          const wanted = (await heldSession(record.sessionId)) === 'link';
          withdrawn = !wanted;
          return wanted;
        };
        await signOut(record.screen, { thisDeviceOnly: true, stillWanted });
        // Withdrawn: the next check reads again. Signed out: stay covered until the reload.
        if (withdrawn) setEnding(false);
        else clearPendingLink(record.sessionId);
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

  return ending;
}
