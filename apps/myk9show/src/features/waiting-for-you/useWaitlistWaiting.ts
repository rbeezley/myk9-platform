import { useEffect, useMemo } from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { getClassesWithWaitlistCounts } from '@/services/database/waitlists';
import { replicatedWaitlistEntriesTable } from '@/services/replication/ReplicatedWaitlistEntriesTable';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { WAITLIST_READ_TABLES } from '@/services/database/waitlists/replicaDependencies';
import { judgeDayCapacityKey, useJudgeDayCapacity } from '@/hooks/queries/useJudgeDayCapacity';
import { useTrialCapacity } from '@/hooks/queries/useTrialCapacity';
import { judgeDaysIfCurrent } from '@/hooks/queries/judgeDaysIfCurrent';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { findRunOutOffers } from './runOutOffers';
import { toSpotClass } from './spotClass';
import { trialEntryLimits } from './trialEntryLimits';
import { findOpenWaitlistSpots } from './waitlistSpots';
import { summarizeWaitlistWaiting, type WaitlistWaiting } from './waitlistWaiting';

/** Under the Waitlist tab's own key, so its one `reload` also refreshes this read. */
const waitingKey = (showId: string) => ['waitlist', showId, 'waiting'] as const;

/** The show's classes, and the waitlist rows of those with anyone waiting, an offer, or a run-out. */
async function readWaitlist(showId: string) {
  const { data, error } = await getClassesWithWaitlistCounts(showId);
  if (error) throw error;
  const withRows = data.filter(
    cls =>
      (cls.run_out_count ?? 0) > 0 || (cls.waitlist_count ?? 0) > 0 || (cls.offered_count ?? 0) > 0
  );
  const rows = await Promise.all(
    withRows.map(cls => replicatedWaitlistEntriesTable.getByClass(cls.id))
  );
  return { classes: data, waitlist: rows.flat() };
}

const waitlistReadOptions = (showId: string) =>
  queryOptions({
    queryKey: waitingKey(showId),
    queryFn: () => readWaitlist(showId),
    networkMode: 'always',
    staleTime: 0,
    refetchOnMount: 'always',
  });

type WaitlistRead = Awaited<ReturnType<typeof readWaitlist>>;
const selectTrialEntryLimits = ({ classes }: WaitlistRead) => trialEntryLimits(classes);

/**
 * How full each trial with its own entry limit is (MYK9-3672), from the read above. Undefined
 * until it is read, so an unread trial never shows as empty. `useWaitlistWaiting`, which Show Desk
 * also mounts, re-reads it when the waitlist changes.
 */
export function useTrialEntryLimits(showId: string | null | undefined, manages: boolean) {
  const enabled = Boolean(showId) && manages;
  const { data } = useQuery({
    ...waitlistReadOptions(showId ?? ''),
    enabled,
    select: selectTrialEntryLimits,
  });
  // A disabled query still returns what is cached; someone who no longer manages the show sees none.
  return enabled ? data : undefined;
}

const selectViewCounts = ({ classes }: WaitlistRead) => ({
  waiting: classes.reduce((sum, cls) => sum + (cls.waitlist_count ?? 0), 0),
  // A class switched on by itself, or with anyone waiting, offered or run out.
  inUse: classes.some(
    cls =>
      cls.allows_waitlist === true ||
      (cls.waitlist_count ?? 0) + (cls.offered_count ?? 0) + (cls.run_out_count ?? 0) > 0
  ),
});

/**
 * Whether Entry Forms offers a Waitlist view, and how many dogs are waiting (MYK9-3712). A show
 * that takes no waitlist and no draw has none, unless one class takes a waitlist by itself, or a
 * dog is already waiting, holding an offer or has one that ran out: those must stay reachable. The count is this device's, so it works
 * offline; `useWaitlistWaiting`, which Entry Forms also mounts, re-reads it on a change.
 */
export function useWaitlistViewChoice(showId: string): { offered: boolean; waiting: number } {
  const { data } = useQuery({ ...waitlistReadOptions(showId), select: selectViewCounts });
  const { data: settings } = useQuery(waitListSettingsQueryOptions(showId));
  const takes = !!settings && (settings.allowWaitlists || settings.entryMethod === 'random_draw');
  return { offered: takes || !!data?.inUse, waiting: data?.waiting ?? 0 };
}

/**
 * The Waitlist's "waiting for you" for one show (the Show Desk pill and the Actions menu row): the
 * offers that ran out, and the classes with a spot to offer and a dog waiting for it.
 *
 * Spots come from `findOpenWaitlistSpots`, the calculation the Waitlist page reads too, and count
 * only when the show's automatic offering is off (with it on, the app offers the spot itself) and
 * the server's judge-day figures are loaded. The waitlist rows are the replica's; the judge-day
 * figures and the setting are online reads, so offline there is no spot to show.
 *
 * Returns `null` while it cannot be said (not yet read, read failed, or the viewer does not manage
 * the show and nothing is read): a zero is only ever a read answer.
 */
export function useWaitlistWaiting(
  showId: string | null | undefined,
  /** Only a viewer who manages the show reads it. */
  manages = true,
  /** The show is closed: a run-out offer asks for nothing (MYK9-3819). */
  showClosed = false
): WaitlistWaiting | null {
  return useWaitlistWaitingState(showId, manages, showClosed).waiting;
}

/**
 * `useWaitlistWaiting` plus whether a read behind it is still on its way (not failed, not paused
 * offline), so a caller that counts can wait for it instead of publishing a half-read count.
 */
export function useWaitlistWaitingState(
  showId: string | null | undefined,
  /** Only a viewer who manages the show reads it. */
  manages = true,
  /** The show is closed: a run-out offer asks for nothing (MYK9-3819). */
  showClosed = false
): { waiting: WaitlistWaiting | null; loading: boolean } {
  const queryClient = useQueryClient();
  const enabled = Boolean(showId) && manages;
  const read = useQuery({ ...waitlistReadOptions(showId ?? ''), enabled });
  const judgeDayRead = useJudgeDayCapacity(enabled ? showId! : undefined);
  const settingsRead = useQuery({
    ...waitListSettingsQueryOptions(showId ?? ''),
    enabled,
  });
  const settings = settingsRead.data;
  // Only an explicit "off" waits for a person; an unread or defaulted setting never shows a spot.
  const spotsWaitForAPerson = settings?.autoOffer === false;

  // The replica reporting a change (an offer, a withdrawal, an expiry) re-reads this and the
  // judge-day figures: a changed waitlist moves them, and the spot is judged against both.
  useEffect(() => {
    if (!showId || !manages) return;
    const onChange = () => {
      void queryClient.invalidateQueries({ queryKey: waitingKey(showId) });
      void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
    };
    const unsubscribes = WAITLIST_READ_TABLES.map(({ table }) =>
      table.subscribe(onChange, { emitCurrent: false })
    );
    return () => unsubscribes.forEach(unsubscribe => unsubscribe());
  }, [manages, queryClient, showId]);

  // A cached answer is not used while offline, parked or failed (the page asks the same way).
  const isOnline = useIsOnline();
  const judgeDays = judgeDaysIfCurrent(judgeDayRead, isOnline);
  const hasTrialLimits = Boolean(read.data?.classes.some(cls => cls.trial?.max_total_entries));
  const trialSpotsLeft = useTrialCapacity(enabled ? showId! : undefined, hasTrialLimits, isOnline);
  const spots = useMemo(
    () =>
      enabled && read.data
        ? findOpenWaitlistSpots({
            classes: read.data.classes.map(toSpotClass),
            waitlist: read.data.waitlist,
            judgeDays,
            trialSpotsLeft,
          })
        : null,
    [enabled, read.data, judgeDays, trialSpotsLeft]
  );

  // The next dog's name for the pill, read once a spot is known.
  const nextDogIds = (spotsWaitForAPerson && spots && !spots.unknown ? spots.rows : [])
    .flatMap(row => (row.nextInLine ? [row.nextInLine.dogId] : []))
    .sort();
  const dogNames = useQuery({
    queryKey: [...waitingKey(showId ?? ''), 'dogs', nextDogIds],
    queryFn: async () => {
      const dogs = await Promise.all(nextDogIds.map(id => replicatedDogsTable.getDogById(id)));
      return new Map(
        dogs.flatMap(dog => (dog ? [[dog.id, dog.callName || dog.name || ''] as const] : []))
      );
    },
    enabled: enabled && nextDogIds.length > 0,
    networkMode: 'always',
  });

  // Facts, not the query results: those are new objects on every render (MYK9-3678).
  const settingRead = isQueryCurrent(settingsRead, isOnline);
  const readCurrent = isQueryCurrent(read, isOnline);
  const waiting = useMemo(() => {
    if (!enabled || !read.data) return null;
    const { classes, waitlist } = read.data;
    return summarizeWaitlistWaiting({
      runOut: findRunOutOffers(waitlist),
      classNameById: new Map(classes.map(cls => [cls.id, cls.name])),
      spots,
      spotsWaitForAPerson,
      settingRead,
      readCurrent,
      dogNameById: dogNames.data,
      onWaitlist: classes.reduce(
        (total, cls) => total + (cls.waitlist_count ?? 0) + (cls.offered_count ?? 0),
        0
      ),
      showClosed,
    });
  }, [
    enabled,
    read.data,
    spots,
    spotsWaitForAPerson,
    settingRead,
    readCurrent,
    dogNames.data,
    showClosed,
  ]);
  const loading = enabled && (read.isLoading || settingsRead.isLoading || judgeDayRead.isLoading);
  return { waiting, loading };
}
