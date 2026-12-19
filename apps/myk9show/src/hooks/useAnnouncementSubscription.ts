import { useEffect, useMemo } from 'react';
import { useMatch } from 'react-router-dom';
import { useAnnouncementStore } from '@/store/announcementStore';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowDayData } from '@/hooks/queries/useShowDayData';
import { useAccountTodayEntries } from '@/features/show-today/accountTodayEntries';
import { useShowStore } from '@/store/showStore';

/**
 * Manages announcement store subscription lifecycle.
 * Combines two show ID sources:
 *   - Exhibitors: shows they have entries for today (via useShowDayData AND
 *     useAccountTodayEntries — see below)
 *   - Officials: the show they're managing in Mission Control (via showStore)
 *   - Ringside: the show the `/at-show/:showId` route is on, so a judge or steward with no
 *     entry in that show (or an anonymous passcode session) keeps its announcements
 *     (MYK9-3191). `AtShowAnnouncementSubscription` subscribes the same store to that show, and
 *     this app-level hook runs after it, so without the route show it replaced the ringside
 *     subscription with an empty one.
 * Mount once inside AuthProvider tree (App.tsx, not main.tsx — needs useAuthContext).
 */
export function useAnnouncementSubscription() {
  const { userWithRoles } = useAuthContext();
  const subscribe = useAnnouncementStore(s => s.subscribe);
  const unsubscribe = useAnnouncementStore(s => s.unsubscribe);

  // Exhibitor path: shows they have entries for today. Two sources, unioned:
  // `useShowDayData` reads the offline REPLICA, which can still be cold-empty
  // right after sign-in — before entries/classes/trials/shows have synced —
  // and reports "no shows today" as fact (MYK9-802). `useAccountTodayEntries`
  // is the same account-scoped RPC the My Shows "Show day is here" banner
  // already reads to answer the identical question, so unioning it here means
  // the inbox can never disagree with the banner about which shows are today's.
  const { activeShows } = useShowDayData();
  const accountTodayEntries = useAccountTodayEntries();
  const exhibitorShowIds = useMemo(() => {
    const ids = new Set(activeShows.map(s => s.showId));
    for (const entry of accountTodayEntries.data ?? []) ids.add(entry.showId);
    return [...ids];
  }, [activeShows, accountTodayEntries.data]);

  // Official path: show they're managing in Mission Control
  const selectedShowId = useShowStore(s => s.selectedShowId);

  // Ringside path: the show on the URL, whoever the account is.
  const ringsideShowId = useMatch('/at-show/:showId/*')?.params.showId;

  // Union all sources, deduplicated
  const subscriptionKey = useMemo(() => {
    const ids = new Set(exhibitorShowIds);
    if (selectedShowId) ids.add(selectedShowId);
    if (ringsideShowId) ids.add(ringsideShowId);
    return [...ids].sort().join('\0');
  }, [exhibitorShowIds, selectedShowId, ringsideShowId]);
  const showIds = useMemo(
    () => (subscriptionKey ? subscriptionKey.split('\0') : []),
    [subscriptionKey]
  );

  useEffect(() => {
    // An anonymous ringside passcode session has no account but is admitted to this show.
    if (!userWithRoles && !ringsideShowId) {
      unsubscribe();
      return;
    }

    subscribe(showIds);

    return () => {
      unsubscribe();
    };
  }, [userWithRoles, ringsideShowId, subscriptionKey, showIds, subscribe, unsubscribe]);
}
