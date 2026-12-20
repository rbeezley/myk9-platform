import { useCallback, useMemo } from 'react';

import { SecretaryCockpit } from './cockpit/SecretaryCockpit';
import { ReadyForShowDaySection } from './cockpit/ReadyForShowDaySection';
import { BeforeYouCanPublishSection } from './cockpit/BeforeYouCanPublishSection';
import { isPublishListCollapsed } from './cockpit/publishList';
import { FocusedClassResultsDataProvider } from './cockpit/FocusedClassResultsData';
import { ShowDeskToolPanel, type ShowDeskToolSection } from './ShowDeskToolsSheet';
import { ShowMapMessageHandlerDialog } from './ShowMapMessageHandlerDialog';
import { ShowMapMoveUpDialog } from './ShowMapMoveUpDialog';
import { useMoveUpTargets } from './useMoveUpTargets';
import { buildMoveUpClassLabeler, classIdsEnteredByDog } from './buildMoveUpTargets';
import { getTrialTimezone } from '@/features/registries';
import { showIsNationals } from '@/features/registries/akcNationals';
import { RefusedScoresSection } from './refusedScores/RefusedScoresSection';
import { computeShowDeskStatus } from './showDeskStatus';
import { getRankedActions } from './showMapActions';
import { getClosedShowEntryBlock, isShowClosedForEntries } from './closedShowEntryBlock';
import { useShowDeskSnapshot } from './useShowDeskSnapshot';
import { buildSecretaryCockpitModel } from './cockpit/secretaryCockpitModel';
import { buildShowAttention } from './showAttention';
import { waitingSourcesUnread } from './showDeskWaitingSignals';
import { usePublishShowAttentionLabel } from './showAttentionLabelStore';
import { WaitlistSpotChoice } from './cockpit/WaitlistSpotChoice';
import { resolveShowMapActionExecution } from './showMapActionExecution';
import type { BuildShowMapTreeInput } from './showMapTypes';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';

interface ShowDeskPanelProps extends BuildShowMapTreeInput {
  canManageShow: boolean;
  scopeNow?: Date | undefined;
  tools?: readonly ShowDeskToolSection[];
  /** Entered/pending per class for the schedule rows (MYK9-943); absent until read. */
  entryBreakdownByClassId?: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  /** Re-reads the page's entries after a class-table Check-in write (MYK9-1797). */
  onRefreshEntries?: EntriesRefresh | undefined;
  /** The stored entries by id, so a real Pull can be put back from the class table (MYK9-2038). */
  putBackEntries?: ReadonlyMap<string, EntryManagementEntry> | undefined;
  /** The show's judge roster, for the Ready for show day premium requirements (MYK9-2643). */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
  /** MYK9-3254: incident and task counts (null = unread) so this page can publish the tab count. */
  attentionExtras?: { incidentReportableCount: number | null; tasksOpenCount: number | null };
  /** True while the schedule or entries are not read yet, so the count is not a calm zero. */
  attentionUnread?: boolean;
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
  tools,
  entryBreakdownByClassId,
  onRefreshEntries,
  putBackEntries,
  judges,
  attentionExtras,
  attentionUnread,
}: ShowDeskPanelProps) {
  const {
    state,
    tree,
    waitlistPending,
    trialLabelById,
    paperwork,
    snapshot,
    effectiveScopeNow,
    waiting,
  } = useShowDeskSnapshot({
    show,
    trials,
    classes,
    entries,
    canManageShow,
    scopeNow,
    putBackEntries,
  });
  // MYK9-3254: the Needs Attention tab count, from this page's own snapshot (no second build).
  const attention = useMemo(
    () =>
      buildShowAttention({
        showId: show.id,
        cockpitItems: buildSecretaryCockpitModel(snapshot, {}).attention.all,
        cockpitUnread: attentionUnread ?? false,
        cockpitPartial: waitingSourcesUnread(waiting),
        incidentReportableCount: attentionExtras?.incidentReportableCount ?? null,
        tasksOpenCount: attentionExtras?.tasksOpenCount ?? null,
      }),
    [attentionExtras, attentionUnread, show.id, snapshot, waiting]
  );
  usePublishShowAttentionLabel(show.id, canManageShow ? attention.countLabel : '');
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
  const desk = useMemo(
    () => computeShowDeskStatus({ show, trials, tree, now: effectiveScopeNow }),
    [effectiveScopeNow, show, tree, trials]
  );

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
      {...(canManageShow && {
        // Inside Needs attention, not a banner of its own (MYK9-2968).
        waitlist: (
          <WaitlistSpotChoice
            showId={show.id}
            waitlist={waiting.waitlist}
            timeZone={trials.length > 0 ? getTrialTimezone(trials[0]) : null}
            trialLabelById={trialLabelById}
            closedBlock={getClosedShowEntryBlock(isShowClosedForEntries(show.status), 'accept')}
          />
        ),
        waitlistPending,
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
  const publishList = canManageShow && (
    <BeforeYouCanPublishSection
      show={show}
      trials={trials}
      classes={classes}
      now={effectiveScopeNow}
      judges={judges}
    />
  );
  // On show day the publish list is one closed line after the class work (MYK9-2775).
  const publishListLast = isPublishListCollapsed(show, trials, effectiveScopeNow);
  // MYK9-3246: with classes on the schedule, the schedule and the class panel come first and the
  // readiness rows (publish steps, show-day checklist) follow them. Every row keeps
  // its place on this page; only its order changes. With no classes yet the rows ARE the work, so
  // they stay on top.
  const scheduleFirst = canManageShow && classes.length > 0;
  const readinessRows = (
    <>
      {desk.status === 'setup' && (
        <div
          className="rounded-md border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
          role="status"
        >
          Show-day work has not started. Entries are on the Entry Forms tab, and show setup is here
          on Show Desk.
        </div>
      )}
      {!publishListLast && publishList}
      {canManageShow && (
        <ReadyForShowDaySection
          show={show}
          trials={trials}
          classes={classes}
          now={effectiveScopeNow}
          entryBreakdownByClassId={entryBreakdownByClassId}
          paperwork={{ byClassId: paperworkByClassId, available: paperworkAvailable }}
          printTrackingInUse={snapshot.printTrackingInUse}
          judges={judges}
        />
      )}
    </>
  );
  return (
    <div className="space-y-2">
      {/* INTENT: no button row here (MYK9-1317). Add Trial and Select classes are Actions-menu
          rows; paper scoring is per class, in the focused class's Class work. The heading stays
          for screen readers and the load-readiness probe. */}
      <h2 className="sr-only">Your show</h2>
      {tools && <ShowDeskToolPanel tools={tools} />}
      {/* MYK9-2017: scores a judge's device had refused, for the secretary to key. */}
      {canManageShow && (
        <RefusedScoresSection showId={show.id} isNationals={showIsNationals(show)} />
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
      {publishListLast && publishList}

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
