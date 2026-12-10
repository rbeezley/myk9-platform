/**
 * At-show class picker: trial-grouped staff navigation, assignment-first judge
 * navigation, and owned-entry-first exhibitor navigation. Novice A/B sections
 * share one card and route to the combined entry list.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getClassIds, type ClassEntry } from '@myk9/ringside';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { useOnlineStatus } from '@/lib/networkUtils';
import { areReplicationTablesPendingFirstSync } from '@/utils/replicationSyncEmptyState';
import { useAtShowClassList } from './useAtShowClassList';
import { useMyAtShowEntries } from './useMyAtShowEntries';
import { useMyAtShowEntryDetails } from './useMyAtShowEntryDetails';
import { AtShowMyEntriesToday } from './AtShowMyEntriesToday';
import {
  isExhibitorOnlyForAtShow,
  toAtShowClassSummary,
  type AtShowClassSummary,
  type AtShowTrialSummary,
} from './myAtShowEntryDetails.helpers';
import { getTrialTimezone } from '@/features/registries';
import { useSelfCheckinStateMap } from '@/hooks/queries/useSelfCheckinEnabled';
import { AtShowClassListSections } from './AtShowClassListSections';
import { AtShowClassListSkeleton } from './AtShowClassListSkeleton';
import { WIDE_COLUMN } from './atShowClassListLayout';
import { formatAtShowTrialHeading } from './atShowTrialHeading';
import { useNow } from '@/hooks/useNow';
import { useCollapsedTrials } from './useCollapsedTrials';
import { useAtShowPickerClasses } from './useAtShowPickerClasses';
import { useAtShowClassCards } from './useAtShowClassCards';
import { RingDayDoneCard } from './RingDayDoneCard';
import { useAtShowClassRefresh } from './useAtShowClassRefresh';
import { useAtShowRealtimeRefresh } from './useAtShowRealtimeRefresh';
import { syncAtShowData } from './atShowDataAdapter';
import {
  AtShowClassListToolbar,
  AtShowClassRefreshButton,
  AtShowClassRefreshResult,
} from './AtShowClassListToolbar';
import {
  AtShowClassListEmptyScreen,
  AtShowClassListErrorScreen,
  AtShowClassListNoAssignmentsScreen,
  AtShowClassListScopeUnknownScreen,
} from './AtShowClassListScreens';
import {
  DEFAULT_CLASS_LIST_SORT,
  DEFAULT_CLASS_LIST_TAB,
  classMatchesSearch,
  classMatchesTab,
  countByTab,
  sortClassCards,
  sortYourRingCards,
} from './atShowClassListFilter';

/** The scopes the picker's own rows come from. */
const CLASS_DATA_TABLES = ['shows', 'trials', 'classes'] as const;
import { ClassListUpAndMenu } from './ClassListUpAndMenu';
import { useRingsideListSnapshot } from './menu/useRingsideListSnapshot';
import { selectNextUpForCard } from './atShowNextUpPreview';
import { useIsFreshReadPending } from './useIsFreshReadPending';
import { useMyAtShowJudgeAssignments } from './useMyAtShowJudgeAssignments';
import { OfflineReadyBadge } from '@/features/offline-readiness/OfflineReadyBadge';
import { useSyncNote } from '@/components/shows/ShowDetails/ShowSyncStatus';
import { syncNoteBadgeProps } from './scoresNotSent/scoresNotSentPath';
import { isJudgeOnlyAtShow } from './isJudgeOnlyAtShow';
import { deriveRingsideJudgePersonIdFromClaim } from '@/store/ringsideGrantStore';

/**
 * Staff-only readiness action. Rendered in EVERY branch of the page — the
 * moment the device most needs priming is precisely when classes or
 * assignments failed to load, so hiding it behind the happy path would
 * withhold the recovery action when it matters (MYK9-203).
 */
function AtShowOfflineReadySlot({
  showId,
  isExhibitorOnly,
}: {
  showId: string | undefined;
  isExhibitorOnly: boolean;
}) {
  const note = useSyncNote();
  if (isExhibitorOnly) return null;
  return (
    <div className="mb-1 flex justify-center">
      <OfflineReadyBadge showId={showId} {...syncNoteBadgeProps(showId, note)} />
    </div>
  );
}

export const AtShowClassListPage: React.FC = () => {
  const { showId } = useParams<{ showId: string }>();
  const navigate = useNavigate();
  const {
    groups,
    nextUpByClassId,
    entriesByClassId,
    organization,
    showName,
    showDateLabel,
    showLocation,
    clubId,
    isLoading,
    error,
    classDataHydration,
    entryCountsAvailable,
    refresh,
  } = useAtShowClassList(showId);
  const { status: syncStatus } = useReplicationSync();
  const { hasRole, user } = useAuthContext();
  const {
    assignedClassIds,
    isUnknown: assignmentsUnknown,
    error: assignmentError,
    isLoading: assignmentsLoading,
    retry: retryAssignments,
  } = useMyAtShowJudgeAssignments(showId);
  const isOnline = useOnlineStatus();
  const onBackToDashboard = user?.is_anonymous ? undefined : () => navigate('/judge/dashboard');

  // For a judge-only account, keep the picker focused on assigned classes.
  // This is a UI scope; route guards, RLS, and canScore remain the security
  // gates. Broader staff roles still need the full picker for show-day
  // coordination, while anonymous passcode sessions are show-wide by design.
  // A per-judge passcode session (MYK9-1951) is scoped the same way: its claim names
  // the judge. Admin and steward codes name none, so they keep the whole show.
  const isJudgeOnly =
    (Boolean(user) && isJudgeOnlyAtShow({ isAnonymous: Boolean(user?.is_anonymous), hasRole })) ||
    deriveRingsideJudgePersonIdFromClaim(user, showId) !== null;

  // While which classes are theirs is unknown, the page says so and the judge may choose to
  // see the whole show (MYK9-2014); otherwise a judge-only account sees only their own.
  const [seeEveryClass, setSeeEveryClass] = useState(false);
  const scopeToAssignedClasses = isJudgeOnly && !(assignmentsUnknown && seeEveryClass);

  // Minute clock so the Today/past split follows a midnight rollover (MYK9-1224).
  const nowMs = useNow(60_000);

  // Card extras (heart, details, options, upload indicator) and their dialogs.
  const { favoriteClassIds, rowProps, dialogs: cardDialogs } = useAtShowClassCards(showId, groups);

  const { groupedByTrial, yourRingClasses } = useAtShowPickerClasses({
    groups,
    organization,
    scopeToAssignedClasses,
    assignedClassIds,
    favoriteClassIds,
    nowMs,
  });

  // Tabs, search and sort narrow the cards already on the device (works offline).
  const saved = useRingsideListSnapshot('classes');
  const [tab, setTab] = useState(saved?.tab ?? DEFAULT_CLASS_LIST_TAB);
  const [search, setSearch] = useState(saved?.search ?? '');
  const [sort, setSort] = useState(saved?.sort ?? DEFAULT_CLASS_LIST_SORT);
  const allCards = useMemo(() => groupedByTrial.flatMap(group => group.classes), [groupedByTrial]);
  const tabCounts = useMemo(() => countByTab(allCards), [allCards]);
  const visibleByTrial = useMemo(
    () =>
      groupedByTrial.map(({ trial, classes }) => ({
        trial,
        classes: sortClassCards(
          classes.filter(card => classMatchesTab(card, tab) && classMatchesSearch(card, search)),
          sort
        ),
      })),
    [groupedByTrial, tab, search, sort]
  );
  // Your ring follows the selected tab too: for a judge-only account it IS the picker,
  // so a tab that hid it would hide their completed classes.
  const visibleYourRing = useMemo(
    () =>
      sortYourRingCards(
        yourRingClasses.filter(
          ({ entry }) => classMatchesTab(entry, tab) && classMatchesSearch(entry, search)
        ),
        sort
      ),
    [yourRingClasses, tab, search, sort]
  );

  const { phase: refreshPhase, refresh: refreshClasses } = useAtShowClassRefresh(
    showId,
    isOnline,
    refresh
  );

  // Entries added at the desk reach the cards without a tap: a show-change signal
  // pulls the replica (the hook's refresh re-reads it), and so does coming back
  // to the foreground. Offline it stays idle; the replica read is all there is.
  useAtShowRealtimeRefresh(showId, [], async forceSync => {
    if (forceSync && showId && isOnline) await syncAtShowData(showId, { forceFullSync: true });
    await refresh();
  });

  // Exhibitor show day starts from owned entries, not ringside class
  // administration (design decision, section 3 of the elderly-UX remediation).
  // Staff accounts — including a secretary who also exhibits — keep the
  // class-first default.
  const isExhibitorOnly = isExhibitorOnlyForAtShow(hasRole);

  // MYK9-637 (round 2): a synced show scope proves the entries READ happened, not that it
  // returned every class's rows. A judge's replica holds only their assigned classes and an
  // exhibitor's only their own entries, so a class outside that set would read `0 / 0`.
  const seesEveryEntryInShow = !isJudgeOnly && !isExhibitorOnly;
  const hasTrustedEntryCount = useCallback(
    (entry: ClassEntry) =>
      entryCountsAvailable &&
      (seesEveryEntryInShow || getClassIds(entry).every(id => assignedClassIds.has(id))),
    [assignedClassIds, entryCountsAvailable, seesEveryEntryInShow]
  );

  const {
    ownEntryIds,
    isLoading: ownershipLoading,
    isUnknown: ownershipUnknown,
  } = useMyAtShowEntries(showId);
  // 'Your dogs today' must never offer Check In for a class the
  // `self_checkin_entry` RPC will refuse, or for one the cascade hasn't
  // resolved yet (MYK9-800 follow-up) — the tri-state map shares its
  // underlying queries/cache with My Shows' day check-in gate
  // (`useSelfCheckinMap`), so the two surfaces can't disagree about which
  // classes allow self-check-in.
  const allClassIds = useMemo(
    () => groups.flatMap(group => group.classes.map(cls => cls.id)),
    [groups]
  );
  const selfCheckinByClassId = useSelfCheckinStateMap(allClassIds);
  const classesById = useMemo(() => {
    const map = new Map<string, AtShowClassSummary>();
    for (const group of groups) {
      const timeZone = getTrialTimezone(group.trial);
      for (const cls of group.classes) {
        map.set(
          cls.id,
          toAtShowClassSummary(cls, timeZone, selfCheckinByClassId[cls.id] ?? 'unknown')
        );
      }
    }
    return map;
  }, [groups, selfCheckinByClassId]);
  // 'Your dogs today' filters an exhibitor's entries to today's trial in the
  // trial's own timezone (MYK9-800) — one summary per trial, keyed by trial
  // id so an entry can resolve its day even before a class is posted. `label`
  // reuses the same "<trial label> · <date>" heading the trial sections below
  // already render (MYK9-704), so the row picks up trial date + number
  // without inventing a second format for it.
  const trialsById = useMemo(() => {
    const map = new Map<string, AtShowTrialSummary>();
    for (const group of groups) {
      map.set(group.trial.id, {
        date: group.trial.date,
        timezone: getTrialTimezone(group.trial),
        label: formatAtShowTrialHeading(group.trial),
      });
    }
    return map;
  }, [groups]);
  const myEntryDetails = useMyAtShowEntryDetails(
    showId,
    ownEntryIds,
    ownershipLoading,
    classesById,
    trialsById
  );

  // `null` = no manual override yet, so the view tracks ownership as it
  // resolves (starts 'all' while ownEntryIds is still loading, flips to
  // 'mine' once entries are known) without fighting an explicit user choice.
  // Kept in the URL (`?view=`) so the ringside menu's return control restores it.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const manualView = requestedView === 'mine' || requestedView === 'all' ? requestedView : null;
  const setManualView = useCallback(
    (next: 'mine' | 'all') =>
      setSearchParams(
        previous => {
          const params = new URLSearchParams(previous);
          params.set('view', next);
          return params;
        },
        { replace: true }
      ),
    [setSearchParams]
  );
  const view: 'mine' | 'all' =
    manualView ?? (isExhibitorOnly && ownEntryIds.size > 0 ? 'mine' : 'all');

  const handleClassClick = useCallback(
    (entry: ClassEntry) => {
      const ids = getClassIds(entry);
      navigate(
        ids.length === 2
          ? `/at-show/${showId}/class/${ids[0]}/${ids[1]}`
          : `/at-show/${showId}/class/${ids[0]}`
      );
    },
    [navigate, showId]
  );

  const { collapsedTrialIds, toggleTrial } = useCollapsedTrials(showId);

  const hasClasses = groupedByTrial.some(group => group.classes.length > 0);
  const classesStatus = syncStatus.tablesStatus.classes;
  const [classesSettled, setClassesSettled] = useState(classesStatus === 'success');
  useEffect(() => {
    if (classesStatus === 'success') setClassesSettled(true);
  }, [classesStatus]);
  const isFreshReadPending = useIsFreshReadPending(showId, syncStatus.isSyncing, !hasClasses);
  const isClassDataStillSyncing =
    isFreshReadPending ||
    // MYK9-2915: trials can land before classes, leaving trial groups with no classes. Wait for
    // that first classes download only: once classes has settled this session, a routine poll
    // must not swap a settled empty picker for a skeleton (docs/INTENT.md: sync stays background).
    ((groups.length === 0 || (!hasClasses && !classesSettled)) &&
      areReplicationTablesPendingFirstSync(syncStatus, ['shows', 'trials', 'classes', 'entries']));
  const isCheckingOfflineEmptyScope = !isOnline && !hasClasses && classDataHydration === 'checking';

  // An empty picker is only a statement about the SHOW when a read actually
  // reached the device. There are TWO ways that cannot be proven:
  //
  //  - offline, persisted per-scope metadata does not prove that every remote
  //    trial/class row is present. Process-local table status is deliberately
  //    ignored because it resets to 'idle' on every cold boot.
  //  - ONLINE, but the first sync errored -- venue wifi that associates but
  //    does not carry. `areReplicationTablesPendingFirstSync` counts only
  //    'idle'/'syncing', so 'error' reads as settled; and `getAll()` catches
  //    every read failure and returns [] (ReplicatedTableQuery.ts:150-155), so
  //    `error` is null as well. Without the first term the page asserts "this
  //    show has no classes yet" -- the exact false claim this file exists to
  //    prevent, left standing in the one quadrant a `!isOnline` guard excludes.
  const classSyncFailed = CLASS_DATA_TABLES.some(
    table => syncStatus.tablesStatus[table] === 'error'
  );
  const classDataNeverReachedDevice =
    classSyncFailed || (!isOnline && classDataHydration !== 'hydrated');

  if (isLoading || isClassDataStillSyncing || isCheckingOfflineEmptyScope || assignmentsLoading) {
    return (
      <>
        <div className={`ringside-root ${WIDE_COLUMN} px-4 pt-4`}>
          <AtShowOfflineReadySlot showId={showId} isExhibitorOnly={isExhibitorOnly} />
        </div>
        <AtShowClassListSkeleton />
      </>
    );
  }

  const readySlot = <AtShowOfflineReadySlot showId={showId} isExhibitorOnly={isExhibitorOnly} />;

  if (error) {
    return (
      <AtShowClassListErrorScreen
        showId={showId}
        clubId={clubId}
        readySlot={readySlot}
        onRetry={refresh}
      />
    );
  }

  if (isJudgeOnly && assignmentsUnknown && !seeEveryClass) {
    return (
      <AtShowClassListScopeUnknownScreen
        readySlot={readySlot}
        isOnline={isOnline}
        onRetry={retryAssignments}
        onSeeEveryClass={() => setSeeEveryClass(true)}
        onBack={onBackToDashboard}
      />
    );
  }

  if (isJudgeOnly && !assignmentsUnknown && assignedClassIds.size === 0) {
    return <AtShowClassListNoAssignmentsScreen readySlot={readySlot} onBack={onBackToDashboard} />;
  }

  if (view === 'mine') {
    return (
      <AtShowMyEntriesToday
        showId={showId as string}
        showName={showName}
        showDateLabel={showDateLabel}
        venue={showLocation}
        {...myEntryDetails}
        onSeeAllClasses={() => setManualView('all')}
      />
    );
  }

  if (!hasClasses) {
    return (
      <AtShowClassListEmptyScreen
        showId={showId}
        clubId={clubId}
        readySlot={readySlot}
        neverReachedDevice={classDataNeverReachedDevice}
        syncFailed={classSyncFailed}
        onRetry={refresh}
      />
    );
  }

  return (
    // Ringside is used on a tablet in landscape (INTENT s.6). A fixed 672px
    // column left ~half the viewport empty and forced avoidable scrolling
    // mid-show, so the column widens with the display.
    <main className={`ringside-root ${WIDE_COLUMN} px-4 pb-4 pt-1`}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <ClassListUpAndMenu
          showId={showId}
          clubId={clubId}
          snapshot={{ kind: 'classes', tab, search, sort }}
        />
        <div className="flex items-center gap-2">
          {/* Gating on `ownEntryIds.size > 0` alone hid the only route back to an
              exhibitor's own dogs whenever ownership was merely UNKNOWN (a cold
              device at the venue). Offer the door whenever we have entries OR
              cannot rule them out; the destination handles its own empty state. */}
          {/* MYK9-2135: staff with a dog entered get the same door; unknown ownership
              only opens it for exhibitor-only accounts, so staff with no dog see no change. */}
          {(ownEntryIds.size > 0 || (isExhibitorOnly && ownershipUnknown)) && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 gap-1.5 px-3"
              onClick={() => setManualView('mine')}
            >
              Your dogs today
            </Button>
          )}
          <AtShowClassRefreshButton phase={refreshPhase} onRefresh={() => void refreshClasses()} />
        </div>
      </div>

      {/* MYK9-1697: the show name wraps on one compact block, and Find a dog
          and the cheat sheet live in the ringside menu, so the first class is
          in the top half of a phone screen. */}
      {showName && (
        <h1 className="mb-1 text-balance text-center text-base font-semibold leading-tight">
          {showName}
        </h1>
      )}

      <AtShowOfflineReadySlot showId={showId} isExhibitorOnly={isExhibitorOnly} />

      {/* MYK9-1184: the exhibitor's way back to "Your dogs today" is a button,
          so name what this all-days list is. */}
      {isExhibitorOnly && <h2 className="mb-3 px-1 text-sm font-semibold">All classes</h2>}

      {assignmentError && (
        <section
          role="status"
          aria-label="Your ring unavailable"
          className="mb-6 flex items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 p-3 text-warning"
        >
          <p className="min-w-0 flex-1 text-base">
            We couldn&apos;t load your assigned classes. The full class list is still available.
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={retryAssignments}>
            Try again
          </Button>
        </section>
      )}

      <RingDayDoneCard showId={showId} yourRing={yourRingClasses} />

      <AtShowClassListToolbar
        tab={tab}
        onTabChange={setTab}
        counts={tabCounts}
        search={search}
        onSearchChange={setSearch}
        sort={sort}
        onSortChange={setSort}
      />
      <AtShowClassRefreshResult phase={refreshPhase} />

      <AtShowClassListSections
        tab={tab}
        searching={search.trim() !== ''}
        yourRing={visibleYourRing}
        byTrial={visibleByTrial}
        scopeToAssignedClasses={scopeToAssignedClasses}
        collapsedTrialIds={collapsedTrialIds}
        onToggleTrial={toggleTrial}
        cardProps={entry => ({
          isExhibitorOnly,
          onClick: handleClassClick,
          nextUp: selectNextUpForCard(entry, nextUpByClassId, entriesByClassId),
          entryCountsAvailable: hasTrustedEntryCount(entry),
          ...rowProps(entry),
        })}
      />
      {cardDialogs}
    </main>
  );
};

export default AtShowClassListPage;
