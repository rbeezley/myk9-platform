import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { isAccountSession } from '@/hooks/guestServerRead';
import { useShowStore } from '@/store/showStore';
import { useTrialStore } from '@/store/trialStore';
import { withEntryWindowTimeZones } from '@/utils/entryWindowZones';
import { useOnlineStatus } from '@/lib/networkUtils';
import { REGROUP_INTERVAL_MS } from '@/components/shows/browse/showsPaneGroups';
import { ShowPermissionValidator } from '@/utils/permissionValidation';
import { getUserManagedShows } from '@/utils/show-relationships';
import type { Show } from '@/types/show-types';
import { isOpenShow, pickRailShows, type RailShow } from './currentShow';
import { pinsNeedSync, useCurrentShowPinStore } from './currentShowPinStore';

const NO_SHOWS: Show[] = [];
const NO_PINS: string[] = [];

export interface CurrentShowState {
  /** The sidebar's show shortcuts, in order. */
  railShows: RailShow[];
  /** Managed shows not yet closed or cancelled; only these can be pinned. */
  openShows: Show[];
  /** The stored pins that still count. */
  pinnedShowIds: string[];
}

/**
 * The show shortcuts for the rail, read from the shows replica (the shows store) so they work
 * offline. "Manages" is what the Shows list's Managing section means (`getUserManagedShows`); a
 * site admin manages every show, so nothing is singled out and they get no item.
 */
export function useCurrentShow(): CurrentShowState {
  const { user, userWithRoles, isAdmin } = useAuthContext();
  // Guests never read the shared replica and must not be given an online read here (INTENT
  // MYK9-780 in useBrowseShowsList.ts); the account replica is already loaded by the auth-gated sync.
  const readsReplica = isAccountSession(user);
  const rawShows = useShowStore(s => (readsReplica ? s.shows : NO_SHOWS));
  const trials = useTrialStore(s => s.trials);
  const shows = useMemo(() => withEntryWindowTimeZones(rawShows, trials), [rawShows, trials]);
  const [now, setNow] = useState(() => new Date());
  // Pins belong to the account; a guest or passcode session has none.
  const accountId = readsReplica ? (user?.id ?? null) : null;
  const pinsOwner = useCurrentShowPinStore(state => state.userId);
  const pinList = useCurrentShowPinStore(state => state.list);
  const pinnedIds = useCurrentShowPinStore(state => state.pinnedIds);
  const storedPins = accountId && pinsOwner === accountId ? pinnedIds : NO_PINS;
  const isOnline = useOnlineStatus();

  useLayoutEffect(() => {
    useCurrentShowPinStore.getState().load(accountId);
  }, [accountId]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), REGROUP_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  const managedShows = useMemo(() => {
    if (isAdmin || !userWithRoles) return [];
    const userId = userWithRoles.databaseUserId ?? userWithRoles.id;
    const visible = ShowPermissionValidator.filterShows(shows, userWithRoles);
    return getUserManagedShows(
      userId,
      visible,
      userWithRoles.roles ?? [],
      userWithRoles.scopes ?? []
    );
  }, [isAdmin, userWithRoles, shows]);

  const openShows = useMemo(() => managedShows.filter(isOpenShow), [managedShows]);

  // Only someone with a show to pin asks the account, so an exhibitor costs no request. The
  // device's old pins are carried over after the account has answered, never merged blind.
  const canPin = openShows.length > 0;
  useEffect(() => {
    if (!canPin || pinsOwner !== accountId) return;
    const store = useCurrentShowPinStore.getState();
    const closed = managedShows.filter(show => !isOpenShow(show)).map(show => show.id);
    store.adoptDevicePins(
      openShows.map(show => show.id),
      closed
    );
    if (isOnline && pinsNeedSync(useCurrentShowPinStore.getState())) {
      void store.sync(closed);
    }
  }, [accountId, pinsOwner, canPin, openShows, managedShows, isOnline, pinList]);
  const railShows = useMemo(
    () => pickRailShows(openShows, storedPins, now),
    [openShows, storedPins, now]
  );
  const pinnedShowIds = useMemo(
    () => storedPins.filter(id => openShows.some(show => show.id === id)),
    [storedPins, openShows]
  );

  return { railShows, openShows, pinnedShowIds };
}
