import { useEffect, useMemo } from 'react';
import { useMessageStore } from '@/store/messageStore';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowDayData } from '@/hooks/queries/useShowDayData';
import { useShowStore } from '@/store/showStore';
import { useEntryStore } from '@/store/entryStore';
import { useOwnedDogs } from '@/hooks/useOwnedDogs';
import { selectOwnedDogIds } from '@/utils/dogOwnership';
import { selectMessageShows } from '@/features/messages/messageShowScope';

function retryIncompleteSubscription() {
  const state = useMessageStore.getState();
  if (state.error && !state._subscribing && state.currentShowIds.length > 0) {
    void state.subscribe(state.currentShowIds);
  }
}

/**
 * Manages message store subscription lifecycle.
 * Mirrors useAnnouncementSubscription — combines two show ID sources:
 *   - Exhibitors: shows they have entries for today (via useShowDayData)
 *   - Officials: the show they're managing in Mission Control (via showStore)
 * Mount once inside AuthProvider tree (App.tsx, not main.tsx — needs useAuthContext).
 */
export function useMessageSubscription() {
  const { user, userWithRoles, hasRole } = useAuthContext();
  const subscribe = useMessageStore(s => s.subscribe);
  const unsubscribe = useMessageStore(s => s.unsubscribe);
  const setCurrentUserId = useMessageStore(s => s.setCurrentUserId);
  const setStaffShowIds = useMessageStore(s => s.setStaffShowIds);

  // Set current user ID whenever auth changes
  useEffect(() => {
    if (user?.id) {
      setCurrentUserId(user.id);
    }
  }, [user?.id, setCurrentUserId]);

  // Exhibitor path: shows they have entries for today
  const { activeShows } = useShowDayData();
  const exhibitorShowIds = useMemo(() => activeShows.map(s => s.showId), [activeShows]);

  // Official path: show they're managing in Mission Control
  const selectedShowId = useShowStore(s => s.selectedShowId);
  const shows = useShowStore(s => s.shows);
  const storeEntries = useEntryStore(s => s.entries);
  // Exhibitor path: all locally discoverable entered shows, including upcoming
  // shows that are not part of the active show-day data set. Only this person's own dogs count,
  // so read just those (MYK9-2975): the whole roster is every dog on the system for staff.
  const databaseUserId = userWithRoles?.databaseUserId;
  const dogs = useOwnedDogs(databaseUserId);
  const exhibitorEnteredShowIds = useMemo(() => {
    if (!databaseUserId) return [];
    const ownedDogIds = selectOwnedDogIds(dogs, databaseUserId);
    const showIds = new Set<string>();
    for (const entry of storeEntries) {
      if (ownedDogIds.has(entry.dogId) && entry.showId) {
        showIds.add(entry.showId);
      }
    }
    return [...showIds];
  }, [databaseUserId, dogs, storeEntries]);

  // F24: this is where the widening actually happened. Gating on the GLOBAL roles and
  // then mapping the whole store subscribed a club secretary to every show the app had
  // loaded, including other clubs' shows pulled in for public browsing -- and because
  // this hook and the Messages page share one `subscribe`, an app-level re-run would
  // overwrite a scoped page subscription with the wide one. Same club-scoped predicate
  // as the page, mirroring `threads_select`.
  const managedShowIds = useMemo(
    () => selectMessageShows(shows, userWithRoles, hasRole).map(show => show.id),
    [shows, userWithRoles, hasRole]
  );

  // Staff shows get a `message-staff` live topic; the server admits only those the user may read.
  const managedShowIdsKey = managedShowIds.join(',');
  useEffect(() => {
    setStaffShowIds(managedShowIdsKey ? managedShowIdsKey.split(',') : []);
  }, [managedShowIdsKey, setStaffShowIds]);

  // Union both sources, deduplicated
  const showIdsKey = useMemo(() => {
    const ids = new Set<string>();
    for (const showId of exhibitorShowIds) ids.add(showId);
    for (const showId of exhibitorEnteredShowIds) ids.add(showId);
    if (selectedShowId) ids.add(selectedShowId);
    for (const showId of managedShowIds) ids.add(showId);
    return [...ids].sort().join(',');
  }, [exhibitorShowIds, exhibitorEnteredShowIds, selectedShowId, managedShowIds]);
  const showIds = useMemo(() => (showIdsKey ? showIdsKey.split(',') : []), [showIdsKey]);

  // Replication and auth refreshes replace objects even when their values stay
  // equal. Restart channels only for changed membership or auth data, retaining
  // every auth field so permission/scope changes still refresh the subscription.
  const authKey = userWithRoles ? JSON.stringify(userWithRoles) : null;

  // The channels and everything already read live as long as the signed-in identity does. A
  // membership change below only reads the shows that are new, so it must not tear them down.
  useEffect(() => {
    if (!authKey) return;
    return () => unsubscribe();
  }, [authKey, unsubscribe]);

  useEffect(() => {
    if (authKey) void subscribe(showIds);
  }, [authKey, showIds, subscribe]);

  // Healthy subscriptions are stable. Failed initial reads may recover when
  // replication/auth refreshes or connectivity returns, without a polling loop.
  useEffect(() => {
    if (userWithRoles) retryIncompleteSubscription();
  }, [activeShows, dogs, storeEntries, shows, userWithRoles]);

  useEffect(() => {
    if (!authKey) return;
    window.addEventListener('online', retryIncompleteSubscription);
    return () => window.removeEventListener('online', retryIncompleteSubscription);
  }, [authKey]);
}
