import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { features } from '@/config/features';
import { queryKeys } from '@/lib/queryClient';
import { showQueryKeys } from '@/hooks/queries/useShowsDatabase';
import { isAccountSession } from '@/hooks/guestServerRead';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  ATTENDED_SHOW_LOADED_EVENT,
  ensureShowLoaded,
  PAST_SHOW_RETRY_EVENT,
  type PastShowLoadState,
} from '@/services/replication/pastShowLoader';

/** A cold start asks again while the show row is still arriving. */
/** Pages wait on the show row for this many retries (about 8 s) before showing what they have. */
const HOLD_LOADING_RETRIES = 2;
const PENDING_RETRY_MS = [2000, 6000, ...Array.from({ length: 40 }, () => 15000)];

/**
 * MYK9-2913: opening a completed show loads its trials and classes
 * (a first sync leaves them out). `not-downloaded` means offline with nothing cached. Only a
 * signed-in account loads: a guest or passcode session never writes the device replica.
 */
export function useEnsureShowLoaded(showId: string | undefined): PastShowLoadState | 'loading' {
  const queryClient = useQueryClient();
  const { user, getUserRoles } = useAuthContext();
  // The account registers once its roles resolve; opening a show before then must run again.
  const roleKey = [...getUserRoles()].sort().join(',');
  const isAccount = isAccountSession(user);
  const [state, setState] = useState<{ showId: string; value: PastShowLoadState } | null>(null);

  useEffect(() => {
    if (
      !showId ||
      !isAccount ||
      !(features.replicationSkipPastShows || features.replicationAttendedShowsOnly)
    )
      return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pendingRetries = 0;
    const run = () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      pendingRetries = 0;
      attempt();
    };
    const attempt = () => {
      if (cancelled) return;
      void ensureShowLoaded(showId, undefined, () => {
        if (!cancelled) setState({ showId, value: 'downloading' });
      })
        .catch((): PastShowLoadState => 'failed')
        .then(value => {
          if (cancelled) return;
          if (value === 'pending') {
            const delay = PENDING_RETRY_MS[pendingRetries++];
            // Hold pages in loading only briefly: a show id with no row (deleted, never shared)
            // must reach its own not-found state, while the retries carry on in the background.
            if (pendingRetries > HOLD_LOADING_RETRIES) setState({ showId, value: 'ready' });
            if (delay !== undefined) {
              if (timer) clearTimeout(timer);
              timer = setTimeout(attempt, delay);
            } else {
              // The show row never arrived: stop holding pages in loading.
              setState({ showId, value: 'ready' });
            }
            return;
          }
          setState({ showId, value });
          if (value === 'loaded') {
            const keys = [
              queryKeys.show(showId),
              showQueryKeys.detail(showId),
              ['trials'],
              ['classes'],
            ];
            for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
          }
        });
    };
    run();
    // MYK9-3018: an opened show's armbands and judges landed in the background.
    const refreshAttendedData = () => {
      void queryClient.invalidateQueries({ queryKey: ['judges', 'assignments'] });
      void queryClient.invalidateQueries({ queryKey: ['armbands'] });
    };
    window.addEventListener(ATTENDED_SHOW_LOADED_EVENT, refreshAttendedData);
    // Coming back online retries a show that was not downloaded.
    window.addEventListener('online', run);
    window.addEventListener(PAST_SHOW_RETRY_EVENT, run);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener(ATTENDED_SHOW_LOADED_EVENT, refreshAttendedData);
      window.removeEventListener('online', run);
      window.removeEventListener(PAST_SHOW_RETRY_EVENT, run);
    };
  }, [showId, isAccount, roleKey, queryClient]);

  // Nothing loads for a guest or a missing id, so there is nothing to wait for.
  if (
    !showId ||
    !isAccount ||
    !(features.replicationSkipPastShows || features.replicationAttendedShowsOnly)
  )
    return 'ready';
  return state && state.showId === showId ? state.value : 'loading';
}
