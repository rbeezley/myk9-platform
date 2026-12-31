import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useNotificationStore } from '@/store/notificationStore';
import { useNotificationDelivery } from '@/hooks/useNotificationDelivery';
import { useShowChannelsLive } from '@/hooks/useShowChannelsLive';
import {
  fetchClassRowsById,
  fetchClassSnapshot,
  fetchNotificationSnapshot,
  fetchWatchedClassIds,
} from '@/hooks/notificationSnapshotSources';
import {
  mergeClassRows,
  mergeClassSnapshot,
  mergeShowSnapshot,
} from '@/hooks/notificationSnapshotMerge';
import {
  mergeEntryChanges,
  readEntryChanges,
  type EntryChanges,
  type ReadMarks,
} from '@/hooks/notificationChangesRead';
import { useShowDayData } from '@/hooks/queries/useShowDayData';
import { useShowStore } from '@/store/showStore';
import { useDogsByOwnerQuery } from '@/hooks/queries/useDogsDatabase';
import { getPrimaryRole } from '@/context/authContextHelpers';
import { showNudgeJitterMs } from '@/features/show-live-sync/showNudgeGate';
import {
  RECONNECT_REJOIN_JITTER_MS,
  reconnectJitterMs,
} from '@/features/show-live-sync/reconnectJitter';
import {
  subscribeToShowChanges,
  type ShowChangeSignal,
} from '@/features/show-live-sync/showChangeSignal';
import {
  buildYourTurnPayload,
  buildClassStartingPayload,
  buildResultsPostedPayload,
} from '@myk9/notifications';
import { useFavoriteArmbandsByShow } from '@/features/at-show/dogFavoritesSync';
import {
  watchSetSize,
  watchedUpcomingEntries,
  type NotificationWatchSet,
} from '@/hooks/notificationWatchSet';
import {
  isStillInClass,
  queueCheckInStatus,
  type NotificationEntryRow,
} from '@/hooks/queueCheckInStatus';
import { detectConflicts, STORED_CLASS_IN_PROGRESS } from '@/utils/conflictDetection';
import { deliverCheckInReminders } from '@/hooks/notificationCheckInGate';
import type { ClassContext } from '@/utils/conflictDetection';
import { hasRunOrder } from '@/utils/showEntryRunQueue';
import { resolveClaim } from '@myk9/ringside/run-queue';
import { readOwnClaimStates } from '@/hooks/queries/useMyEntryQueuePlaces';
import type { ShowEntry } from '@/store/entry-store-types';
import { getTrialTimezone } from '@/features/registries';
import { exhibitorShowDayHref, MY_SHOWS_PATH } from '@/utils/exhibitorShowDayLink';

const DEDUP_WINDOW_MS = 60_000;
const REFRESH_DEBOUNCE_MS = 400;
// Stable identity for "no shows", so the channel hook does not resubscribe each render.
const EMPTY_SHOW_IDS: readonly string[] = [];

interface ClassRow {
  id: string;
  name: string;
  status: string | null;
  is_scoring_finalized: boolean;
  results_released_at: string | null;
  /** MYK9-1969: true = judged on paper, null = follows the show (the server answers that). */
  scores_on_paper?: boolean | null;
  /** The class's trial and its show's device-scoring switch (the claim fallback, MYK9-1970). */
  trial?: {
    show_id?: string | null;
    /** MYK9-2134: the trial's calendar day and zone, to pick Ringside or My Shows. */
    date?: string | null;
    timezone?: string | null;
    show?: { uses_device_scoring?: boolean | null } | null;
  } | null;
}

interface NotificationSnapshot extends ReadMarks {
  entries: unknown[];
  classes: unknown[];
  /** When the request that produced this snapshot STARTED (MYK9-742). */
  startedAt?: number;
}

/** What the monitor last saw of one class, to tell a change from a state. */
interface ObservedClass {
  released: boolean;
  inProgress: boolean;
  entryIds: ReadonlySet<string>;
  inRingEntryId: string | null;
}

/** The previous snapshot, for the user it was taken for. */
interface Observed {
  userId: string | null;
  classes: ReadonlyMap<string, ObservedClass>;
}

function isRevealableResult(
  resultStatus: string | null | undefined,
  resultsReleasedAt: string | null | undefined
): boolean {
  return resultStatus === 'qualified' && Boolean(resultsReleasedAt);
}

/**
 * MYK9-2134: where an alert about a class the exhibitor entered opens. Ringside
 * on the trial day, My Shows otherwise (also when the class's trial is unknown);
 * never the class page.
 */
function exhibitorAlertUrl(classRow: ClassRow | undefined): string {
  const trial = classRow?.trial;
  if (!trial?.show_id) return MY_SHOWS_PATH;
  return exhibitorShowDayHref({
    showId: trial.show_id,
    trialDate: trial.date,
    timezone: trial.date ? getTrialTimezone({ timezone: trial.timezone }) : undefined,
  });
}

function buildResultsActionUrl(
  classRow: ClassRow | undefined,
  userEntries: ShowEntry[],
  entryResultStatuses: ReadonlyMap<string, string | null>,
  resultsReleasedAt: string | null | undefined
): string {
  if (
    userEntries.length === 1 &&
    isRevealableResult(entryResultStatuses.get(userEntries[0].id), resultsReleasedAt)
  ) {
    return `/exhibitor/entries?resultEntryId=${encodeURIComponent(userEntries[0].id)}`;
  }

  return exhibitorAlertUrl(classRow);
}

export function useNotificationMonitor(): void {
  const { userWithRoles, getUserRoles } = useAuthContext();
  // The monitor runs on every route, not only under the show presence provider, so it works out its
  // own spread from the account's highest role and never writes the gate's shared width (MYK9-3334).
  const spreadRoleRef = useRef<string | undefined>(undefined);
  const spreadRole = userWithRoles ? getPrimaryRole(getUserRoles?.() ?? []) : undefined;
  const preferences = useNotificationStore(state => state.preferences);
  const { deliver } = useNotificationDelivery();
  const { activeShows } = useShowDayData();
  const selectedShowId = useShowStore(state => state.selectedShowId);

  const showIdsKey = useMemo(() => {
    const ids = new Set(activeShows.map(show => show.showId));
    if (selectedShowId) ids.add(selectedShowId);
    return [...ids].sort().join(',');
  }, [activeShows, selectedShowId]);
  const showIds = useMemo(() => (showIdsKey ? showIdsKey.split(',') : []), [showIdsKey]);

  const dogsQuery = useDogsByOwnerQuery(
    userWithRoles?.databaseUserId ?? '',
    Boolean(userWithRoles?.databaseUserId)
  );
  const dogIdsKey = useMemo(
    () =>
      (dogsQuery.data ?? [])
        .map(dog => (dog as { id: string }).id)
        .sort()
        .join(','),
    [dogsQuery.data]
  );
  const userDogIds = useMemo(() => new Set(dogIdsKey ? dogIdsKey.split(',') : []), [dogIdsKey]);

  // The watch set is owned dogs UNION favorited armbands (MYK9-79). Favorites
  // come from the server mirror, so they survive a backgrounded PWA; the query
  // is disabled when signed out, which keeps anonymous passcode sessions on the
  // owned-only (i.e. empty) watch set with no push path.
  const favoriteArmbandsByShow = useFavoriteArmbandsByShow(showIds);
  const watchSet = useMemo<NotificationWatchSet>(
    () => ({ ownedDogIds: userDogIds, favoriteArmbandsByShow }),
    [userDogIds, favoriteArmbandsByShow]
  );

  // Poll only with something to watch (MYK9-1306). The 30 s poll is the fallback
  // for a missed broadcast, so it stops while every show channel is subscribed
  // (the signal effect below nudges a refetch on each change) and resumes the
  // moment one drops or the device goes offline. Broadcast is at-most-once, so a
  // channel returning to SUBSCRIBED also triggers one refresh (effect below) to
  // catch up on signals sent during the gap. Channels are opened only when the
  // monitor is actually watching, never for a user with nothing to watch.
  const hasWatched = useMemo(() => watchSetSize(watchSet) > 0, [watchSet]);
  const queryEnabled = showIds.length > 0 && preferences.enabled && hasWatched;
  const channelsLive = useShowChannelsLive(
    preferences.enabled && userWithRoles && hasWatched ? showIds : EMPTY_SHOW_IDS
  );

  // MYK9-3267: the snapshot holds only classes with a watched dog, so a full read follows a change
  // of the watch set (effect below). A class first seen then is a silent baseline.
  const watchKey = useMemo(() => {
    const favorites = [...favoriteArmbandsByShow]
      .map(([showId, armbands]) => `${showId}:${[...armbands].sort().join('|')}`)
      .sort();
    return `${dogIdsKey};${favorites.join(';')}`;
  }, [dogIdsKey, favoriteArmbandsByShow]);

  const queryClient = useQueryClient();
  const queryClientRef = useRef(queryClient);
  const snapshotQuery = useQuery({
    queryKey: ['notification-monitor', 'entries', showIds],
    queryFn: async (): Promise<NotificationSnapshot> => {
      const startedAt = Date.now();
      if (showIds.length === 0) return { entries: [], classes: [], startedAt };
      return { ...(await fetchNotificationSnapshot(showIds, watchSet)), startedAt };
    },
    enabled: queryEnabled,
    staleTime: 30_000,
    refetchInterval: channelsLive ? false : 30_000,
  });

  const lastYourTurnAlert = useRef<Map<string, number>>(new Map());
  const classContextRef = useRef<Map<string, ClassContext>>(new Map());
  const classRowRef = useRef<Map<string, ClassRow>>(new Map());
  const dogNameMap = useRef<Map<string, string>>(new Map());
  const entryResultStatusMapRef = useRef<Map<string, string | null>>(new Map());
  // INTENT (MYK9-735): the in-app monitor alerts only on changes it observes
  // while mounted. The first snapshot after mount, or after the signed-in user
  // changes, is a silent baseline. Server push (push-trigger-scoring,
  // push-trigger-class-status, push-trigger-run-proximity) covers what happened
  // while the user was away; alerting on STATE here re-announced weeks-old
  // results on every sign-in.
  const observedRef = useRef<Observed | null>(null);
  // Set when the app is hidden: backgrounded time counts as "away" too, so the
  // first snapshot processed while visible again is a baseline.
  const awaySinceLastBaselineRef = useRef(false);
  // When the app last became visible, null while hidden. Only a snapshot whose
  // request STARTED at or after it ends the away baseline (MYK9-742): a request
  // begun while hidden can resolve after the resume carrying pre-resume state,
  // and cached data handed back with a refetch error keeps its own, older
  // start. Either path may end it, the explicit refresh or a later poll, so a
  // failed resume refresh cannot leave the monitor silent. A completion time
  // (`dataUpdatedAt`) could not tell these apart; the start time rides in the
  // snapshot itself.
  const visibleSinceRef = useRef<number | null>(null);
  // The live refresh, while the subscription effect is active; used to take the
  // post-away baseline the moment the app is visible again.
  const refreshNowRef = useRef<(() => void) | null>(null);
  const userIdRef = useRef<string | null>(userWithRoles?.id ?? null);
  // MYK9-3205: the last snapshot processed, the base a narrow read is folded into.
  const latestSnapshotRef = useRef<NotificationSnapshot | null>(null);
  // Whose snapshot that is: never the base of another user's narrow read.
  const latestSnapshotUserRef = useRef<string | null>(null);

  const deliverRef = useRef(deliver);
  const preferencesRef = useRef(preferences);
  const userDogIdsRef = useRef(userDogIds);
  const watchSetRef = useRef(watchSet);
  const currentUserId = userWithRoles?.id ?? null;
  useLayoutEffect(() => {
    userIdRef.current = currentUserId;
    queryClientRef.current = queryClient;
    deliverRef.current = deliver;
    preferencesRef.current = preferences;
    userDogIdsRef.current = userDogIds;
    watchSetRef.current = watchSet;
    spreadRoleRef.current = spreadRole;
  });

  // NOTE: this monitor no longer sends push. It used to, gated on
  // `document.visibilityState !== 'visible'`, which required the PWA process to
  // be alive and merely backgrounded — iOS Safari suspends backgrounded PWAs,
  // so the exhibitor with the phone in their pocket at the crate got nothing.
  // Push now originates server-side from push-trigger-run-proximity (migration
  // 20260816120000), which fires on the same in-ring transition and reads the
  // per-user threshold from notification_preferences.lead_dogs. Keeping a
  // client sender as well would double-notify a backgrounded-but-alive app.
  // In-app delivery (toast + voice) stays here.

  const notifyUpcomingDogs = useCallback(async (classId: string, inRingEntryId: string) => {
    const context = classContextRef.current.get(classId);
    if (!context) return;

    if (!context.entries.some(entry => entry.id === inRingEntryId)) return;

    const leadDogs = preferencesRef.current.leadDogs;
    const allClasses = [...classContextRef.current.values()];
    // Watched = owned dogs UNION favorited armbands, deduped to one entry each.
    // `dogsAhead` is the index into the shared run queue — in-ring, scored and
    // pulled dogs already excluded — so it is the same number the entry-list
    // pill shows for this dog.
    const upcoming = watchedUpcomingEntries(context.entries, leadDogs, watchSetRef.current);

    // The server decides whether a place is a live claim (MYK9-1969), including a show whose
    // switch says paper; only `live` may alert. No answer falls back to the class flag above.
    const claims = await readOwnClaimStates(upcoming.map(({ entry }) => entry.id));

    for (const { entry, dogsAhead } of upcoming) {
      // MYK9-1970: only a live place is announced. The server's answer when there is one; for a
      // dog it cannot answer for (a favorite), paper from the class or the show, and otherwise
      // live: the dog just went in the ring, so the phone-scored class cannot be quiet.
      const claim = resolveClaim({
        server: claims.get(entry.id),
        classOnPaper: context.scoresOnPaper,
        showUsesDeviceScoring: context.showUsesDeviceScoring,
        unknown: 'live',
      });
      if (claim !== 'live') continue;
      // The server (`get_my_entry_queue_places`) returns no place for an entry
      // whose run_order is 0 or null, so Ringside shows none. Match it: no
      // place-based alert for an entry that has no run order yet (MYK9-1941).
      if (!hasRunOrder(entry)) continue;
      const now = Date.now();
      const lastAlerted = lastYourTurnAlert.current.get(entry.id);
      if (lastAlerted && now - lastAlerted < DEDUP_WINDOW_MS) continue;
      lastYourTurnAlert.current.set(entry.id, now);

      const conflicts = detectConflicts(entry.dogId, context.classId, allClasses, leadDogs);
      const notification = buildYourTurnPayload({
        dogName: dogNameMap.current.get(entry.dogId) ?? 'Your dog',
        className: context.className,
        dogsAhead,
        armband: entry.registrationData?.armband ?? null,
        ...(conflicts.length > 0 ? { conflicts } : {}),
      });
      notification.actionUrl = exhibitorAlertUrl(classRowRef.current.get(context.classId));
      deliverRef.current(notification);
    }
  }, []);

  const processSnapshot = useCallback(
    (snapshot: NotificationSnapshot) => {
      latestSnapshotRef.current = snapshot;
      latestSnapshotUserRef.current = userIdRef.current;
      const classLookup = new Map<string, ClassRow>();
      const entriesByClass = new Map<string, ShowEntry[]>();
      const nextDogNames = new Map<string, string>();
      const nextResultStatuses = new Map<string, string | null>();
      const stillInClass = new Set<string>();

      for (const rawClass of snapshot.classes) {
        const classRow = rawClass as ClassRow;
        classLookup.set(classRow.id, classRow);
      }

      for (const rawEntry of snapshot.entries) {
        const row = rawEntry as NotificationEntryRow;
        if (row.dog_id && row.dog_call_name) nextDogNames.set(row.dog_id, row.dog_call_name);
        nextResultStatuses.set(row.id, row.result_status);
        if (isStillInClass(row)) stillInClass.add(row.id);

        const mapped: ShowEntry = {
          id: row.id,
          dogId: row.dog_id,
          classId: row.class_id,
          showId: row.show_id,
          checkInStatus: queueCheckInStatus(row),
          status: 'confirmed',
          registrationData: {
            submittedAt: '',
            handler: '',
            entryFee: 0,
            paymentStatus: 'pending',
            armband: row.armband ?? undefined,
            runOrder: row.run_order ?? undefined,
          },
          competitionData: row.is_scored ? { recordedBy: '', recordedAt: '' } : undefined,
          statusHistory: [],
          createdAt: '',
          updatedAt: '',
        };
        const classEntries = entriesByClass.get(row.class_id) ?? [];
        classEntries.push(mapped);
        entriesByClass.set(row.class_id, classEntries);
      }

      const nextContexts = new Map<string, ClassContext>();
      for (const [classId, entries] of entriesByClass) {
        const classRow = classLookup.get(classId);
        nextContexts.set(classId, {
          classId,
          className: classRow?.name ?? classId,
          status: classRow?.status ?? '',
          scoresOnPaper: classRow?.scores_on_paper ?? null,
          showUsesDeviceScoring: classRow?.trial?.show?.uses_device_scoring ?? undefined,
          entries,
        });
      }

      classContextRef.current = nextContexts;
      classRowRef.current = classLookup;
      dogNameMap.current = nextDogNames;
      entryResultStatusMapRef.current = nextResultStatuses;

      const nextObserved = new Map<string, ObservedClass>();
      for (const [classId, classRow] of classLookup) {
        const entries = entriesByClass.get(classId) ?? [];
        nextObserved.set(classId, {
          released: Boolean(classRow.results_released_at),
          inProgress: classRow.status === STORED_CLASS_IN_PROGRESS,
          entryIds: new Set(entries.map(entry => entry.id)),
          inRingEntryId: entries.find(entry => entry.checkInStatus === 'in-ring')?.id ?? null,
        });
      }

      const userId = userIdRef.current;
      const previous = observedRef.current;
      observedRef.current = { userId, classes: nextObserved };
      // Baseline: the first snapshot after mount, after a user change, or after
      // the app was hidden (every snapshot while hidden is a baseline too).
      const wasAway = awaySinceLastBaselineRef.current;
      const visibleSince = visibleSinceRef.current;
      const startedAfterResume =
        visibleSince !== null &&
        snapshot.startedAt !== undefined &&
        snapshot.startedAt >= visibleSince;
      if (wasAway && startedAfterResume) awaySinceLastBaselineRef.current = false;
      if (!previous || previous.userId !== userId || wasAway) return;

      for (const [classId, context] of nextContexts) {
        const classRow = classLookup.get(classId);
        const before = previous.classes.get(classId);
        const now = nextObserved.get(classId);
        // A class first seen in this snapshot (e.g. a newly selected show) is
        // part of the baseline, not a change.
        if (!classRow || !before || !now) continue;
        const userEntries = context.entries.filter(entry => userDogIdsRef.current.has(entry.dogId));

        const startedNow = now.inProgress && !before.inProgress;
        if (startedNow && userEntries.some(entry => stillInClass.has(entry.id))) {
          const starting = buildClassStartingPayload({ className: context.className });
          starting.actionUrl = exhibitorAlertUrl(classRow);
          deliverRef.current(starting);
        }

        if (now.inProgress) {
          void deliverCheckInReminders({
            classId,
            className: context.className,
            // Every entry when the class just started, then only ones that appear while it runs.
            entries: userEntries.filter(entry => startedNow || !before.entryIds.has(entry.id)),
            dogNames: nextDogNames,
            actionUrl: exhibitorAlertUrl(classRow),
            deliver: deliverRef.current,
            userIdRef,
          });
        }

        if (now.released && !before.released && userEntries.length > 0) {
          const results = buildResultsPostedPayload({
            dogName: userEntries
              .map(entry => nextDogNames.get(entry.dogId) ?? 'Your dog')
              .join(', '),
            className: context.className,
          });
          results.actionUrl = buildResultsActionUrl(
            classRow,
            userEntries,
            nextResultStatuses,
            classRow.results_released_at
          );
          deliverRef.current(results);
        }

        if (now.inRingEntryId && now.inRingEntryId !== before.inRingEntryId) {
          void notifyUpcomingDogs(classId, now.inRingEntryId);
        }
      }
    },
    [notifyUpcomingDogs]
  );

  useEffect(() => {
    if (snapshotQuery.data) processSnapshot(snapshotQuery.data);
  }, [snapshotQuery.data, processSnapshot]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        awaySinceLastBaselineRef.current = true;
        visibleSinceRef.current = null;
      } else if (awaySinceLastBaselineRef.current) {
        visibleSinceRef.current = Date.now();
        // Take the baseline now rather than at the next poll, so a change
        // after the user is back is compared against it and still alerts. A
        // change during this one round trip is covered by server push.
        refreshNowRef.current?.();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  const refetchSnapshot = snapshotQuery.refetch;
  useEffect(() => {
    // Nothing to watch means nothing to poll for — but "nothing" is now the
    // union: a user who owns no dogs still gets alerts for favorited armbands.
    if (!preferences.enabled || !userWithRoles || showIds.length === 0 || !hasWatched) {
      return undefined;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let pending = false;
    let disposed = false;
    // What the signals since the last read asked for. A full read (resume, rejoin, first
    // baseline, a failed narrow read) rereads every show; otherwise a signal that names classes
    // rereads only those, and one that does not (a class moved or deleted, or an unscoped
    // change) rereads only its own show (MYK9-3205).
    let fullPending = false;
    const showsPending = new Set<string>();
    const classesPending = new Map<string, Set<string>>();
    // Of those, the classes an entries signal named (MYK9-3862).
    const entrySignalled = new Set<string>();
    // Classes the monitor does not hold, named by an entries signal: whether one now holds a watched
    // dog is asked once per debounced read, not once per signal (MYK9-3267).
    const unknownPending = new Map<string, Set<string>>();

    const readNarrow = async (
      base: NotificationSnapshot,
      shows: Set<string>,
      classes: Map<string, Set<string>>,
      signalled: ReadonlySet<string>
    ): Promise<NotificationSnapshot> => {
      type Read = Awaited<ReturnType<typeof fetchNotificationSnapshot>>;
      const showReads = new Map<string, Read>();
      const classReads: Array<{ showId: string; ids: Set<string>; fresh: Read }> = [];
      const changeReads: Array<{ showId: string; changes: EntryChanges; classRows: unknown[] }> =
        [];
      const readShow = async (showId: string) => {
        showReads.set(showId, await fetchNotificationSnapshot([showId], watchSetRef.current));
      };
      await Promise.all([
        ...[...shows].map(readShow),
        ...[...classes]
          .filter(([showId]) => !shows.has(showId))
          .map(async ([showId, ids]) => {
            // MYK9-3862: only what changed where that is enough, the rest whole.
            const changes = await readEntryChanges(base, showId, ids, signalled);
            if (changes.oversized) return readShow(showId);
            const whole = new Set([...ids].filter(id => !changes.classIds.has(id)));
            const [classRows, fresh] = await Promise.all([
              changes.classIds.size > 0 ? fetchClassRowsById([...changes.classIds]) : [],
              whole.size > 0 ? fetchClassSnapshot([...whole]) : null,
            ]);
            if (changes.classIds.size > 0) changeReads.push({ showId, changes, classRows });
            if (fresh) classReads.push({ showId, ids: whole, fresh });
          }),
      ]);
      // Fold every read into the newest snapshot, not the one this read began from: a full
      // read may have landed meanwhile and other shows must not go back in time. A class read
      // that cannot be trusted (a class vanished or moved, or is new to the monitor) is never
      // patched in: its whole show is read instead and the fold is done again.
      const fold = () => {
        let next: NotificationSnapshot = latestSnapshotRef.current ?? base;
        for (const [showId, fresh] of showReads) next = mergeShowSnapshot(next, fresh, showId);
        const failed = new Set<string>();
        for (const { showId, changes, classRows } of changeReads) {
          if (showReads.has(showId)) continue;
          const merged = mergeClassRows(next, classRows, changes.classIds, showId);
          if (merged) next = mergeEntryChanges(merged, changes.rows, showId, changes.classIds);
          else failed.add(showId);
        }
        for (const { showId, ids, fresh } of classReads) {
          if (showReads.has(showId)) continue;
          const merged = mergeClassSnapshot(next, fresh, ids, showId);
          if (merged) next = merged;
          else failed.add(showId);
        }
        return { next, failed };
      };
      const first = fold();
      if (first.failed.size === 0) return first.next;
      await Promise.all([...first.failed].map(readShow));
      return fold().next;
    };

    const refresh = async (): Promise<void> => {
      if (inFlight) {
        pending = true;
        return;
      }
      inFlight = true;
      const base = latestSnapshotRef.current;
      // A narrow read only refreshes what a signal named, so it can never be the baseline after
      // an away period, and never builds on another user's snapshot.
      const full =
        fullPending ||
        !base ||
        awaySinceLastBaselineRef.current ||
        latestSnapshotUserRef.current !== userIdRef.current;
      const shows = new Set(showsPending);
      const classes = new Map(classesPending);
      const unknown = new Map(unknownPending);
      const signalled = new Set(entrySignalled);
      entrySignalled.clear();
      fullPending = false;
      showsPending.clear();
      classesPending.clear();
      unknownPending.clear();
      try {
        // A full read covers whatever was unknown. Otherwise a class that now holds a watched dog
        // (a late entry, a move-up, an armband assigned) has its whole show read, and the class is
        // a silent baseline.
        if (!full) {
          for (const [showId, ids] of unknown) {
            if (shows.has(showId)) continue;
            const watched = await fetchWatchedClassIds([showId], watchSetRef.current, [...ids]);
            if (watched.length > 0) shows.add(showId);
          }
        }
        if (full) {
          const result = await refetchSnapshot();
          // A failed refetch resolves with the cache's older data: it must not rewind the
          // observed state, and the next read is a full one.
          if (result.isError) fullPending = true;
          if (!disposed && result.data && !result.isError) processSnapshot(result.data);
        } else if (shows.size > 0 || classes.size > 0) {
          const next = await readNarrow(base, shows, classes, signalled);
          if (!disposed) {
            // Keep the query cache as new as the monitor, so a cached older snapshot can never
            // be handed back (a returning show key, a failed refetch).
            queryClientRef.current.setQueryData(['notification-monitor', 'entries', showIds], next);
            processSnapshot(next);
          }
        }
      } catch {
        // The next signal, the 30-second poll while channels are down, or the
        // rejoin refresh repairs a transient failure; the next read is a full one.
        fullPending = true;
      } finally {
        inFlight = false;
        if (!disposed && pending) {
          pending = false;
          void refresh();
        }
      }
    };

    const nudge = () => {
      // MYK9-3334: one wait per burst. The pending sets are read when the timer fires, so a signal
      // that arrives meanwhile is folded in, and a steady run of scores cannot push the read back
      // forever (the wait now includes this device's spread, up to 10 s on an exhibitor phone).
      if (timer) return;
      // The device's own place in the show's spread, so every phone does not read at t+400 ms.
      timer = setTimeout(
        () => {
          timer = null;
          // A hidden tab alerts on nothing; the resume refresh is a full baseline.
          if (document.visibilityState === 'hidden' && awaySinceLastBaselineRef.current) {
            fullPending = true;
            return;
          }
          void refresh();
        },
        REFRESH_DEBOUNCE_MS + showNudgeJitterMs(spreadRoleRef.current)
      );
    };

    const onSignal = (showId: string, signal: ShowChangeSignal) => {
      // Paperwork changes nothing the monitor alerts on.
      if (signal.table === 'paperwork_prints') return;
      if (signal.id) {
        // A class moved or was deleted: its show's classes and entries are reread.
        showsPending.add(showId);
      } else if (!signal.classIds?.length) {
        // Legacy or unscoped: nothing says what changed, so read everything.
        fullPending = true;
      } else {
        // MYK9-3267: the snapshot holds only watched classes. A class it lacks can matter only when an
        // entry arrives in it (a class row change adds no entry), and that is asked at the next
        // debounced read.
        const base = latestSnapshotRef.current;
        const known = base ? new Set(base.classes.map(row => (row as { id: string }).id)) : null;
        const named = known
          ? signal.classIds.filter(classId => known.has(classId))
          : signal.classIds;
        const unknownIds =
          known && signal.table === 'entries'
            ? signal.classIds.filter(classId => !known.has(classId))
            : [];
        if (unknownIds.length > 0) {
          const ids = unknownPending.get(showId) ?? new Set<string>();
          for (const classId of unknownIds) ids.add(classId);
          unknownPending.set(showId, ids);
        }
        if (named.length === 0 && unknownIds.length === 0) return;
        if (named.length > 0) {
          const ids = classesPending.get(showId) ?? new Set<string>();
          for (const classId of named) {
            ids.add(classId);
            if (signal.table === 'entries') entrySignalled.add(classId);
          }
          classesPending.set(showId, ids);
        }
      }
      nudge();
    };

    const unsubscribes = showIds.map(showId =>
      subscribeToShowChanges(showId, signal => onSignal(showId, signal))
    );
    refreshNowRef.current = () => {
      fullPending = true;
      void refresh();
    };
    if (watchChangedUnreadRef.current) {
      watchChangedUnreadRef.current = false;
      refreshNowRef.current();
    }
    return () => {
      disposed = true;
      // The base of a narrow read belongs to these shows and this user; the next read is full.
      latestSnapshotRef.current = null;
      refreshNowRef.current = null;
      if (timer) clearTimeout(timer);
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [preferences.enabled, userWithRoles, showIds, hasWatched, refetchSnapshot, processSnapshot]);

  // While the query is disabled no snapshot is processed, so the observed state
  // would freeze and the first snapshot after re-enabling would alert on
  // everything that happened meanwhile (INTENT MYK9-735). Drop it, and refresh on
  // re-enable so the next snapshot is the silent baseline even when unchanged.
  const wasQueryEnabledRef = useRef(queryEnabled);
  useEffect(() => {
    if (!queryEnabled) {
      observedRef.current = null;
      latestSnapshotRef.current = null;
    } else if (!wasQueryEnabledRef.current) refreshNowRef.current?.();
    wasQueryEnabledRef.current = queryEnabled;
  }, [queryEnabled]);

  const lastWatchKeyRef = useRef(watchKey);
  const watchChangedUnreadRef = useRef(false);
  const wasEnabledForWatchRef = useRef(queryEnabled);
  useEffect(() => {
    const wasEnabled = wasEnabledForWatchRef.current;
    wasEnabledForWatchRef.current = queryEnabled;
    if (lastWatchKeyRef.current === watchKey) return;
    lastWatchKeyRef.current = watchKey;
    // Another show-set's cached snapshot was read under the old watch set and must not come back.
    const currentShows = JSON.stringify(showIds);
    queryClient.removeQueries({
      queryKey: ['notification-monitor', 'entries'],
      predicate: query => JSON.stringify(query.queryKey[2]) !== currentShows,
    });
    // Just becoming enabled is the effect above's read; the monitor's subscription may not exist
    // yet, and the read is then made when it does.
    if (!queryEnabled || !wasEnabled) return;
    if (refreshNowRef.current) refreshNowRef.current();
    else watchChangedUnreadRef.current = true;
  }, [watchKey, queryEnabled, queryClient, showIds]);

  // Catch up when a channel returns to SUBSCRIBED: the interval was off, and
  // signals sent during the gap are lost. Skipped before the first baseline,
  // whose own initial fetch already covers it.
  const wasLiveRef = useRef(false);
  useEffect(() => {
    const rejoined = channelsLive && !wasLiveRef.current && observedRef.current !== null;
    wasLiveRef.current = channelsLive;
    if (!rejoined) return;
    // MYK9-3340: every device in the show rejoins together, so each waits its own share.
    const timer = setTimeout(
      () => refreshNowRef.current?.(),
      reconnectJitterMs(RECONNECT_REJOIN_JITTER_MS)
    );
    return () => clearTimeout(timer);
  }, [channelsLive]);
}
