/**
 * AtShowEntryListPage — Phase 1a host shim for the ringside EntryList page.
 *
 * This is the keystone of Phase 1a: it mounts `@myk9/ringside`'s controlled
 * `EntryListPage` inside myK9Show. The shim is the ONLY host-coupled layer —
 * it owns auth/role derivation, the shared `isDraggingRef`, the `localEntries`
 * mirror, and it assembles every prop bag from the Phase 1a adapters/hooks:
 *
 *   - data       → `useEntryListData` + `createAtShowDataDependencies`
 *   - actions    → `useAtShowEntryListActions` (real check-in writes)
 *   - handlers   → `useAtShowEntryListHandlers` (mostly delegation + stubs)
 *   - filters    → `useEntryListFilters` (pure ringside hook, called shim-side)
 *   - drag       → `useDragAndDropEntries` (pure ringside hook)
 *   - uiState    → `useAtShowEntryListUiState`
 *   - dialogs    → `atShowDialogSlots`
 *   - layout     → `atShowLayoutSlots`
 *   - context    → role + permission helpers from the auth adapter
 *
 * Wrapped by `RingsideShowBoundary` (loading / retry / missing-show notice —
 * never a 404) and the `AtShowAccessGate` access check. The per-show
 * `unified_ringside_enabled` feature flag was removed pre-launch; the surface is
 * available for every show. Several handlers are spike stubs (run-order persist,
 * placement recalc, statistics nav) — all INTENT-noted in their hooks.
 */

import { RingsideMenu } from './menu/RingsideMenu';
import { UnreadMessagesStrip } from './menu/UnreadMessagesStrip';
import { useRingsideListSnapshot } from './menu/useRingsideListSnapshot';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  EntryListPage,
  useEntryListData,
  useEntryListFilters,
  useDragAndDropEntries,
  buildEntryListOwnership,
  type Entry,
  type EntryListDataDependencies,
} from '@myk9/ringside';
import { EmptyClassSignOutNote } from './EmptyClassSignOutNote';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { areReplicationTablesPendingFirstSync } from '@/utils/replicationSyncEmptyState';
import { buildRingsideReplication } from './ringsideCapabilities';
import { notifyRunOrderPersistError } from './runOrderErrorToast';
import { createRunOrderUpdater } from './runOrderUpdater';
import { useRingsideEffectiveRole } from './useRingsideEffectiveRole';
import { useAtShowShowHydration } from './useAtShowShowHydration';
import { EntryListNotices } from './StaleReadNotice';
import { ClassHeaderBanner } from './ClassHeaderBanner';
import { AtShowEntriesNotOnDeviceAction } from './AtShowEntriesNotOnDeviceAction';
import { createAtShowDataDependencies } from './atShowDataAdapter';
import { useAtShowEntryListActions } from './useAtShowEntryListActions';
import { useAtShowEntryListHandlers } from './useAtShowEntryListHandlers';
import { useMaxTimeGate } from './useMaxTimeGate';
import { useRulebookFixedTime } from './slots/maxTimeRule';
import { useAreaCountGate } from './useAreaCountGate';
import { useAtShowEntryListUiState } from './useAtShowEntryListUiState';
import { atShowLayoutSlots } from './slots/atShowLayoutSlots';
import { atShowDialogSlots } from './slots/atShowDialogSlots';
import { useHasClassSettingsLinks } from './slots/classSettingsLinks';
import { useAtShowDogFavoritesSynced } from './dogFavoritesSync';
import { useAtShowFavoriteAlertNudge } from './useAtShowFavoriteAlertNudge';
import { AtShowAddToHomeNudge } from './AtShowAddToHomeNudge';
import { useOwnEntryClaims } from './useOwnEntryClaims';
import { useClassInfoOnPaper } from './useClassInfoOnPaper';
import { ownPillAllowed } from './placeInLineDayGate';
import { useOwnEntryServerPlaces } from './useOwnEntryServerPlaces';
import { useMyRingConflicts } from './useMyRingConflicts';
import { useEntryStatusAccess } from './useEntryStatusAccess';
import { writerForRole } from './entryStatusAccess';
import { useAtShowRealtimeRefresh } from './useAtShowRealtimeRefresh';
import { useAtShowEntryListRefresh } from './useAtShowEntryListRefresh';
import { useClassCancelledStatus, useHoldTapUntilKnown } from './cancelledClassGuard';
import { resolveClassListRoute } from './atShowScoresheetRoutes';

export const AtShowEntryListPage: React.FC = () => {
  const { showId, classId } = useParams<{ showId: string; classId: string }>();
  const navigate = useNavigate();
  const { status: syncStatus } = useReplicationSync();

  // ── Role + permissions ────────────────────────────────────────────────
  // Account RBAC → primary ShowRole → ringside's 4-role enum, with a Phase 1c
  // show-scoped passcode grant overriding the mapping. The resolved role feeds
  // the data hook and the permission bag so both agree. Shared with the combined-list and
  // scoresheet shims via `useRingsideEffectiveRole`.
  const { showRole, ringsideRole, hasPermission } = useRingsideEffectiveRole(showId);
  // Device-local favorites, mirrored to `dog_favorites` when signed in so the
  // notification monitor can watch them for "your turn" push (MYK9-79).
  const { favoriteArmbands, toggleFavoriteArmband } = useAtShowDogFavoritesSynced(showId);
  const { showAddToHomeNudge, nudgeReason, installInstructions, dismissNudge } =
    useAtShowFavoriteAlertNudge(favoriteArmbands);

  const replication = useMemo(() => buildRingsideReplication(), []);

  // ── Data ──────────────────────────────────────────────────────────────
  // Shared drag ref — passed to both the data hook (suppress sync snap-back)
  // and the drag hook (sets it during a drag).
  const isDraggingRef = useRef<boolean>(false);

  const dependencies = useMemo<EntryListDataDependencies>(
    () => ({
      auth: {
        role: ringsideRole,
        showContext: showId ? { licenseKey: showId } : null,
      },
      ...createAtShowDataDependencies(),
    }),
    [ringsideRole, showId]
  );

  const {
    entries,
    classInfo: adapterClassInfo,
    isRefreshing,
    fetchError,
    refresh,
  } = useEntryListData({
    // exactOptionalPropertyTypes: omit `classId` rather than pass an explicit
    // `undefined`; the hook disables its query when classId is absent anyway.
    ...(classId ? { classId } : {}),
    isDraggingRef,
    dependencies,
  });

  const classInfo = useClassInfoOnPaper(showId, adapterClassInfo);

  const { refresh: manualRefresh } = useAtShowEntryListRefresh(showId, refresh);

  const showHydration = useAtShowShowHydration(showId, syncStatus, refresh);
  const isFirstShowHydrationPending = showHydration === 'pending';
  const notOnDevice =
    showHydration === 'not-arrived' ? (
      <AtShowEntriesNotOnDeviceAction showId={showId} refresh={refresh} />
    ) : undefined;

  // An exhibitor-role account (including an admin who entered an exhibitor
  // passcode) lacks the staff RLS authority the replicated writer needs, so its
  // check-in writes must route through the ownership-scoped `self_checkin_entry`
  // RPC — otherwise the optimistic update sticks locally but never syncs.
  const actions = useAtShowEntryListActions({
    refresh,
    writer: writerForRole(ringsideRole),
  });
  const isInitialEntryDataSyncing =
    entries.length === 0 &&
    (isFirstShowHydrationPending ||
      areReplicationTablesPendingFirstSync(syncStatus, ['shows', 'trials', 'classes', 'entries']));
  const pageActions = useMemo(
    () => ({ ...actions, isSyncing: actions.isSyncing || isInitialEntryDataSyncing }),
    [actions, isInitialEntryDataSyncing]
  );

  // ── Realtime: scoring/check-in changes elsewhere re-sync this list ─────
  useAtShowRealtimeRefresh(showId, classId ? [classId] : [], refresh);

  // ── Shim-owned entry mirror state (see uiState hook ownership note) ────
  const [localEntries, setLocalEntries] = useState<Entry[]>([]);

  // ── Filters (pure ringside hook, called shim-side — Path A) ────────────
  const savedFilters = useRingsideListSnapshot('entries')?.filters;
  const {
    activeTab,
    setActiveTab,
    sortBy: sortOrder,
    setSortBy: setSortOrder,
    searchTerm,
    setSearchTerm,
    filteredEntries,
    pendingEntries,
    completedEntries,
    notRunningEntries,
    dragEntries,
    entryCounts,
  } = useEntryListFilters({
    entries: localEntries,
    initialFilters: savedFilters,
    // The host owns the counting rule; the package groups rows by what it is
    // handed rather than re-deriving one it cannot see (MYK9-645).
    entryClassification: classInfo?.entryClassification,
    prioritizeInRing: true,
    deprioritizePulled: true,
    defaultSort: 'run',
  });

  const currentEntries = activeTab === 'pending' ? pendingEntries : completedEntries;

  // ── Drag-and-drop (pure ringside hook) ─────────────────────────────────
  // Persist run order through the shared helper — see persistEntryRunOrder for
  // the offline-first / ringside-RLS details. The drag hook owns the optimistic
  // local reorder + grace period; we only queue the writes here.
  // MYK9-1734: save, then re-read the list before the drag guard ends, so the page never copies
  // the pre-drop order back over the drop (the card flipped back for ~1.5s on Android).
  const updateExhibitorOrder = useMemo(
    () => createRunOrderUpdater(() => refresh(false)),
    [refresh]
  );

  // A drag whose write never QUEUED used to be silent: the reordered list stayed
  // on screen and the steward worked the gate from an order that existed only on
  // their phone. Notify, then re-derive from the replicated data -- the write is
  // per-row, so a failure may be partial and only a refresh can settle what
  // actually landed.
  const handleRunOrderPersistError = useCallback(
    (error: unknown) => {
      notifyRunOrderPersistError(error);
      void refresh(true);
    },
    [refresh]
  );

  const { sensors, handleDragStart, handleDragEnd, isDragging } = useDragAndDropEntries({
    localEntries,
    setLocalEntries,
    // Drag mode shows every pending dog, so the snapshot is never a filtered subset (MYK9-1808).
    currentEntries: dragEntries,
    updateExhibitorOrder,
    isDraggingRef,
    onPersistError: handleRunOrderPersistError,
  });

  // ── UI state bag ───────────────────────────────────────────────────────
  const { uiState, uiActions } = useAtShowEntryListUiState({
    localEntries,
    setLocalEntries,
    setActiveTab,
    setSortOrder,
    setSearchTerm,
  });

  // MYK9-1625: a flexible-area class with no area count asks for it first, since
  // the scoresheet and Max Time need it. Max time then waits its turn.
  const { asking: askingAreaCount, gateEntryClick: areaCountGateEntryClick } = useAreaCountGate({
    classId,
    registry: classInfo?.registry,
    ready: uiState.hasCompletedInitialLoad,
    canManage: hasPermission('canManageClasses'),
    showRole,
    setAreaCountDialogOpen: uiActions.setAreaCountDialogOpen,
    setAreaCountRequirements: uiActions.setAreaCountRequirements,
  });

  // MYK9-1099: a judge-set class with no max time asks for it before the first dog.
  const { gateEntryClick: maxTimeGateEntryClick } = useMaxTimeGate({
    classIds: classId ? [classId] : [],
    ready: uiState.hasCompletedInitialLoad && !askingAreaCount,
    canSetMaxTime: hasPermission('canManageClasses'),
    showRole,
    setMaxTimeDialogOpen: uiActions.setMaxTimeDialogOpen,
    setMaxTimeRequiredWarning: uiActions.setMaxTimeRequiredWarning,
  });

  // MYK9-1847: each entry is judged by its own class, so one cancelled section blocks only itself.
  // MYK9-1911: until the class replica has answered, a tap waits (as the gates above do) rather
  // than open the scoresheet of a class that may be cancelled.
  const { isClassCancelled, known: cancelledKnown } = useClassCancelledStatus([classId]);
  const gateEntryClick = useHoldTapUntilKnown(
    cancelledKnown,
    useCallback(
      () => areaCountGateEntryClick() || maxTimeGateEntryClick(),
      [areaCountGateEntryClick, maxTimeGateEntryClick]
    )
  );

  // ── Scoresheet route (wired fully in Phase 1h — may 404 until then) ────
  const buildScoreSheetRoute = useCallback(
    (entry: Entry) => `/at-show/${showId}/class/${classId}/score/${entry.id}`,
    [showId, classId]
  );

  // ── Who may change a check-in status here (MYK9-1807) ───────────────────
  const selfCheckinEnabled = classInfo?.selfCheckin ?? true;
  const selfCheckinFor = useCallback(() => selfCheckinEnabled, [selfCheckinEnabled]);
  const { statusAccess, statusRefusalFor, ownershipNotice, ownEntryIds } = useEntryStatusAccess({
    role: ringsideRole,
    showId,
    selfCheckinFor,
  });
  const entriesIncomplete = showHydration === 'not-arrived';

  // ── Handlers ────────────────────────────────────────────────────────────
  const handlers = useAtShowEntryListHandlers({
    actions,
    replication,
    classId,
    localEntries,
    hasPermission,
    navigate,
    buildScoreSheetRoute,
    gateEntryClick,
    isClassCancelled,
    statusRefusalFor,
    refresh,
    manualRefresh,
    setActiveStatusPopup: uiActions.setActiveStatusPopup,
    setActiveResetMenu: uiActions.setActiveResetMenu,
    setResetMenuPosition: uiActions.setResetMenuPosition,
    setResetConfirmDialog: uiActions.setResetConfirmDialog,
    setIsDragMode: uiActions.setIsDragMode,
    setIsManualRefreshing: uiActions.setIsManualRefreshing,
    setActiveTab,
    setLocalEntries,
  });

  // ── Effects: mirror fetched entries → localEntries; mark initial load ──
  // Mirrors myK9Q's useEntryListEffects (which we don't reuse — it pulls
  // host-specific singletons). Skips the mirror during a drag so optimistic
  // reorders aren't clobbered by an incoming sync.
  // `isDragging` is a dep (not just the ref) so the mirror re-runs when a drag
  // ENDS — the drag hook clears `isDraggingRef` inside a grace-period timeout
  // (a ref mutation that wouldn't re-trigger this effect on its own), so a
  // sync that lands mid-drag would otherwise be dropped until an unrelated
  // future refetch. The ref stays as the synchronous skip-guard.
  useEffect(() => {
    if (isDraggingRef.current) return;
    // Syncing fetched data into the optimistic mirror is the intended pattern
    // here (the mirror diverges from `entries` between syncs), matching the
    // project's other external-data → state effects.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLocalEntries(entries);
  }, [entries, isDragging]);

  const { hasCompletedInitialLoad } = uiState;
  const { setHasCompletedInitialLoad, setIsLoaded } = uiActions;
  useEffect(() => {
    if (!isRefreshing && !isInitialEntryDataSyncing && !hasCompletedInitialLoad) {
      setHasCompletedInitialLoad(true);
      setIsLoaded(true);
    }
  }, [
    isRefreshing,
    isInitialEntryDataSyncing,
    hasCompletedInitialLoad,
    setHasCompletedInitialLoad,
    setIsLoaded,
  ]);

  // ── Ownership annotations (own-dog highlight + dogs-ahead pills) ────────
  // Built from the same `localEntries` array the page renders, so the pill
  // can never disagree with the visible list. Undefined for accounts with no
  // entries here (staff, passcode grantees) — rendering is then unchanged.
  // While the show's entries have not all arrived, no place in line (MYK9-1809).
  const conflictLabels = useMyRingConflicts(showId, ownEntryIds);
  const claims = useOwnEntryClaims(showId, ownEntryIds, localEntries);
  const serverPlaces = useOwnEntryServerPlaces(ownEntryIds, showId);
  const ownership = useMemo(
    () =>
      buildEntryListOwnership(
        localEntries,
        ownEntryIds,
        conflictLabels,
        // MYK9-2092: before the trial day the whole own-dog pill is hidden, not only the place.
        ownPillAllowed(entriesIncomplete, classInfo?.trialDate),
        claims,
        serverPlaces
      ),
    [
      localEntries,
      ownEntryIds,
      conflictLabels,
      entriesIncomplete,
      classInfo?.trialDate,
      claims,
      serverPlaces,
    ]
  );

  // ── Context bag ──────────────────────────────────────────────────────────
  const canManageClasses = hasPermission('canManageClasses');
  const rulebookFixedTime = useRulebookFixedTime(classId ? [classId] : []);
  const hasSettingsLinks = useHasClassSettingsLinks(showId);
  return (
    <>
      {/* `.ringside-root` scopes the ported myK9Q visual layer (@myk9/ringside
          styles) to this subtree only — no bleed into the rest of myK9Show. */}
      <main className="ringside-root">
        {showAddToHomeNudge && (
          <AtShowAddToHomeNudge
            reason={nudgeReason}
            installInstructions={installInstructions}
            onDismiss={dismissNudge}
          />
        )}
        <EntryListNotices
          partial={entriesIncomplete && entries.length > 0}
          own={ownershipNotice}
          onRetry={manualRefresh}
        />
        <EntryListPage
          classId={classId}
          data={{ entries, classInfo }}
          dataStatus={{ isRefreshing, fetchError, refresh, notOnDevice }}
          handlers={handlers}
          actions={pageActions}
          uiState={uiState}
          uiActions={uiActions}
          derived={{
            activeTab,
            sortOrder,
            searchTerm,
            filteredEntries,
            pendingEntries,
            completedEntries,
            notRunningEntries,
            currentEntries,
            dragEntries,
            entryCounts,
          }}
          favorites={{ favoriteArmbands, onToggleFavoriteArmband: toggleFavoriteArmband }}
          {...(ownership ? { ownership } : {})}
          drag={{ sensors, handleDragStart, handleDragEnd, isDraggingRef }}
          dialogs={atShowDialogSlots}
          layout={atShowLayoutSlots}
          context={{
            role: ringsideRole,
            hasPermission,
            statusAccess,
            entriesIncomplete,
            // INTENT (spike): hide org-rule max-time + class-settings options
            // for anyone who can't manage classes. A faithful org-rule pass
            // (mirroring myK9Q's hasRuleDefinedMaxTimes) lands in the UI sprint.
            hideMaxTimeOption: !canManageClasses || rulebookFixedTime,
            hideSettingsOption: !canManageClasses || !hasSettingsLinks,
            // MYK9-2012: pinned inside the header's sticky block.
            // MYK9-2013: once every dog has a result, one tap marks the class complete.
            banner: (
              <ClassHeaderBanner
                showId={showId}
                classIds={[classId]}
                statusCounts={classInfo?.statusCounts}
                canManage={canManageClasses}
                replication={replication}
                refresh={() => refresh()}
                version={classInfo}
              />
            ),
            // MYK9-3182: under the header, scrolling with the list, never pinned over scoring.
            belowHeader: <UnreadMessagesStrip />,
            emptyAction: <EmptyClassSignOutNote showId={showId} />,
            up: { label: 'Classes', to: resolveClassListRoute(showId) },
            // One menu (MYK9-1697): the class actions list inside it.
            menu: classActions => (
              <RingsideMenu
                showId={showId}
                screen="entries"
                classActions={classActions}
                snapshot={{
                  kind: 'entries',
                  filters: { activeTab, searchTerm, sortBy: sortOrder, sectionFilter: 'all' },
                }}
              />
            ),
          }}
        />
      </main>
    </>
  );
};

export default AtShowEntryListPage;
