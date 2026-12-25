import { useEffect, useMemo, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { isAccountSession } from '@/hooks/guestServerRead';
import { useShowStore } from '@/store/showStore';
import { useTrialStore } from '@/store/trialStore';
import { withEntryWindowTimeZones } from '@/utils/entryWindowZones';
import { REGROUP_INTERVAL_MS } from '@/components/shows/browse/showsPaneGroups';
import { ShowPermissionValidator } from '@/utils/permissionValidation';
import { getUserManagedShows } from '@/utils/show-relationships';
import type { Show } from '@/types/show-types';
import { isOpenShow, pickRailShows, type RailShow } from './currentShow';
import { useCurrentShowPinStore } from './currentShowPinStore';

const NO_SHOWS: Show[] = [];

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
  const storedPins = useCurrentShowPinStore(state => state.pinnedIds);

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
