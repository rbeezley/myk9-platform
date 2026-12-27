import { useCallback, useMemo } from 'react';

import { SecretaryCockpit } from './cockpit/SecretaryCockpit';
import { ShowDeskCheckInDoor, useCheckInDoor } from './cockpit/ShowDeskCheckInDoor';
import { ReadyForShowDaySection } from './cockpit/ReadyForShowDaySection';
import { SetupShortcutsCard } from '@/features/setup-shortcuts/SetupShortcutsCard';
import { FocusedClassResultsDataProvider } from './cockpit/FocusedClassResultsData';
import { ShowMapMessageHandlerDialog } from './ShowMapMessageHandlerDialog';
import { ShowMapMoveUpDialog } from './ShowMapMoveUpDialog';
import { useMoveUpTargets } from './useMoveUpTargets';
import { buildMoveUpClassLabeler, classIdsEnteredByDog } from './buildMoveUpTargets';
import { showIsNationals } from '@/features/registries/akcNationals';
import { RefusedScoresSection } from './refusedScores/RefusedScoresSection';
import { getRankedActions } from './showMapActions';
import { useShowDeskSnapshot } from './useShowDeskSnapshot';
import { useCombinedAttention } from './useCombinedAttention';
import { ShowDeskIncidentLine } from './ShowDeskIncidentLine';
import { ShowDeskUnsentPaymentsLine } from '@/features/payments/deskPayments/ShowDeskUnsentPaymentsLine';
import { usePublishAttention } from '@/features/publishing/usePublishAttention';
import { resolveShowMapActionExecution } from './showMapActionExecution';
import type { BuildShowMapTreeInput } from './showMapTypes';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';

interface ShowDeskPanelProps extends BuildShowMapTreeInput {
  canManageShow: boolean;
  scopeNow?: Date | undefined;
  /** Entered/pending per class for the schedule rows (MYK9-943); absent until read. */
  entryBreakdownByClassId?: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  /** Re-reads the page's entries after a class-table Check-in write (MYK9-1797). */
  onRefreshEntries?: EntriesRefresh | undefined;
  /** The stored entries by id, so a real Pull can be put back from the class table (MYK9-2038). */
  putBackEntries?: ReadonlyMap<string, EntryManagementEntry> | undefined;
  /** The show's judge roster, for the Ready for show day premium requirements (MYK9-2643). */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
  /** MYK9-3254: incident and task counts (null = unread) so this page can publish the tab count. */
  attentionExtras?: {
    incidentReportableCount: number | null;
    tasksOpenCount: number | null;
    resultsHistoryUnread?: boolean;
  };
  /** True while the schedule or entries are not read yet, so the count is not a calm zero. */
  attentionUnread?: boolean;
  /** A read behind the count failed its last refresh: keep its rows, show a floor. */
  attentionStale?: boolean;
  /** A read behind the count is still on its way, so the tab keeps its last count. */
  attentionPending?: boolean;
  /**
   * The schedule is not a confirmed read: the registry requirements wait for it. The same signal
   * Needs Attention uses (`scheduleHasConfirmedSnapshot`), so both tabs count alike (MYK9-3285).
   */
  scheduleUnread?: boolean;
  /** The schedule is unconfirmed and no read is on its way, so the count may publish a floor. */
  scheduleFailed?: boolean;
}

// INTENT: This is the secretary's live operations cockpit. It projects the
// existing Show Map data and action engine by Trial and Class; it does not own
// duplicate entry, score, report, or result workflows. Those remain deep links
// to their canonical pages.
export default function ShowDeskPanel({
  show,
  trials,
  classes,
  entries,
  canManageShow,
  scopeNow,
  entryBreakdownByClassId,
  onRefreshEntries,
  putBackEntries,
  judges,
  attentionExtras,
  attentionUnread,
  attentionStale,
  attentionPending,
  scheduleUnread,
  scheduleFailed,
}: ShowDeskPanelProps) {
  const {
    state,
    tree,
    paperwork,
    snapshot,
    effectiveScopeNow,
    waiting,
    readsPending,
    readsFailed,
  } = useShowDeskSnapshot({
    show,
    trials,
    classes,
    entries,
    canManageShow,
    scopeNow,
    putBackEntries,
  });
  // MYK9-3285: the publish rows left this page for Needs Attention, but they still count.
  const publish = usePublishAttention({
    show,
    trials,
    classes,
    judges,
    enabled: canManageShow,
    scheduleUnread: scheduleUnread === true,
    scheduleFailed: scheduleFailed === true,
  });
  // MYK9-3254: this page's attention (its incident line), and the tab count published from the same
  // snapshot (no second build). While the desk body does not render, the page mounts the
  // AttentionCountPublisher instead; exactly one of the two is mounted.
  const attention = useCombinedAttention({
    show,
    snapshot,
    waiting,
    publish,
    reads: {
      cockpitUnread: attentionUnread ?? false,
      stale: attentionStale === true || readsFailed,
      incidentReportableCount: attentionExtras?.incidentReportableCount ?? null,
      tasksOpenCount: attentionExtras?.tasksOpenCount ?? null,
      resultsHistoryUnread: attentionExtras?.resultsHistoryUnread === true,
      // Only a viewer who manages the show publishes the count.
      pending: !canManageShow || attentionPending === true || readsPending,
    },
  });
  const { executor, navigateTo, runOrderAutoSort } = state;
  const {
    executeAction,
    moveUpAction,
    closeMoveUpDialog,
    confirmMoveUp,
    moveUpReversal,
    isReversingMoveUp,
    reverseMoveUp,
    messageAction,
    closeMessageDialog,
    confirmMessageHandler,
    isExecuting,
  } = executor;
  const { byClassId: paperworkByClassId, available: paperworkAvailable } = paperwork;

  const checkInTally = useCheckInDoor(show.id, putBackEntries, effectiveScopeNow);

  const runCommand = useCallback(
    (commandId: string) => {
      const action = getRankedActions('root', { tree, now: effectiveScopeNow }).find(
        candidate => `${candidate.id}:${candidate.nodeId}` === commandId
      );
      if (!action) return;
      const execution = resolveShowMapActionExecution(action);
      if (execution.kind === 'disabled') return;
      if (execution.kind === 'navigate') navigateTo(execution.href);
      else executeAction(action, execution);
    },
    [effectiveScopeNow, executeAction, navigateTo, tree]
  );

  const moveUpDogId = moveUpAction
    ? tree.nodesById[moveUpAction.nodeId]?.entryDisplay?.dogId
    : undefined;
  const enteredClassIds = useMemo(
    () => classIdsEnteredByDog(entries, moveUpDogId),
    [entries, moveUpDogId]
  );
  const {
    targets: moveUpTargets,
    capacityState: moveUpCapacityState,
    capacityIsStale: moveUpCapacityIsStale,
  } = useMoveUpTargets(show.id, classes, moveUpAction?.classId, enteredClassIds);
  // MYK9-1385: same label the target list shows; the tree node's label can be a stored name that
  // lacks the section.
  const moveUpCurrentClass = useMemo(() => {
    const node = moveUpAction?.classId
      ? tree.nodesById[`class:${moveUpAction.classId}`]
      : undefined;
    const cls = classes.find(candidate => candidate.id === moveUpAction?.classId);
    return node && cls ? { ...node, label: buildMoveUpClassLabeler(classes)(cls) } : node;
  }, [classes, moveUpAction?.classId, tree]);

  const cockpit = (
    <SecretaryCockpit
      entryBreakdownByClassId={entryBreakdownByClassId}
      onRefreshEntries={onRefreshEntries}
      putBackEntries={putBackEntries}
      showName={show.name}
      snapshot={snapshot}
      {...(canManageShow &&
        checkInTally && {
          checkInDoor: <ShowDeskCheckInDoor showId={show.id} tally={checkInTally} />,
        })}
      {...(canManageShow && {
        attentionLink: (
          <>
            <ShowDeskIncidentLine attention={attention} />
            <ShowDeskUnsentPaymentsLine showId={show.id} />
          </>
        ),
      })}
      canManageShow={canManageShow}
      onCommand={runCommand}
      {...(canManageShow && {
        // F29b phase 2a. Gated on canManageShow for the same reason the entry rows
        // are: an exhibitor-facing render must not get a mutation control.
        runOrder: {
          onAutoSort: runOrderAutoSort.autoSort,
          isAutoSorting: runOrderAutoSort.isAutoSorting,
          onPlaceEntry: runOrderAutoSort.placeEntry,
          lastChange: runOrderAutoSort.lastAutoSort
            ? {
                classId: runOrderAutoSort.lastAutoSort.classId,
                summary: runOrderAutoSort.lastAutoSort.summary ?? 'Run order changed',
              }
            : null,
          onUndo: runOrderAutoSort.undoLastAutoSort,
        },
      })}
    />
  );
  // MYK9-3246: with classes on the schedule, the schedule and the class panel come first and the
  // show-day checklist follows them. With no classes yet it IS the work, so it stays on top. The
  // publish steps live on Needs Attention (MYK9-3285).
  const scheduleFirst = canManageShow && classes.length > 0;
  const readinessRows = canManageShow && (
    <ReadyForShowDaySection
      show={show}
      trials={trials}
      classes={classes}
      now={effectiveScopeNow}
      entryBreakdownByClassId={entryBreakdownByClassId}
      paperwork={{ byClassId: paperworkByClassId, available: paperworkAvailable }}
      printTrackingInUse={snapshot.printTrackingInUse}
      publish={publish}
    />
  );
  return (
    <div className="space-y-2">
      {/* INTENT: no button row here (MYK9-1317). Add Trial and Select classes are Actions-menu
          rows; paper scoring is per class, in the focused class's Class work. The heading stays
          for screen readers and the load-readiness probe. */}
      <h2 className="sr-only">Your show</h2>
      {/* MYK9-2017: scores a judge's device had refused, for the secretary to key. */}
      {canManageShow && (
        <RefusedScoresSection showId={show.id} isNationals={showIsNationals(show)} />
      )}
      {canManageShow && (
        <SetupShortcutsCard
          show={show}
          trialCount={trials.length}
          classCount={classes.length}
          judgeCount={judges?.length}
        />
      )}
      {!scheduleFirst && readinessRows}
      {/* One results read for every finished class picked in turn (MYK9-2693, D1). */}
      {canManageShow ? (
        <FocusedClassResultsDataProvider showId={show.id} paperwork={paperwork}>
          {cockpit}
        </FocusedClassResultsDataProvider>
      ) : (
        cockpit
      )}
      {scheduleFirst && readinessRows}

      {canManageShow && (
        <>
          <ShowMapMoveUpDialog
            open={Boolean(moveUpAction)}
            node={moveUpAction ? tree.nodesById[moveUpAction.nodeId] : undefined}
            currentClass={moveUpCurrentClass}
            targets={moveUpTargets}
            capacityState={moveUpCapacityState}
            capacityIsStale={moveUpCapacityIsStale}
            isSubmitting={isExecuting}
            onOpenChange={open => !open && closeMoveUpDialog()}
            onConfirm={confirmMoveUp}
            {...(moveUpReversal !== undefined && { reversal: moveUpReversal })}
            isReversing={isReversingMoveUp}
            onMoveBack={reverseMoveUp}
          />
          <ShowMapMessageHandlerDialog
            open={Boolean(messageAction)}
            node={messageAction ? tree.nodesById[messageAction.nodeId] : undefined}
            isSubmitting={isExecuting}
            onOpenChange={open => !open && closeMessageDialog()}
            onConfirm={body => confirmMessageHandler({ body })}
          />
        </>
      )}
    </div>
  );
}
