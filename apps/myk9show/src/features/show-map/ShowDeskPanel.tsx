import { useLaptopClassLifecycles } from '@/features/placements/useLaptopClassLifecycles';
import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { SecretaryCockpit } from './cockpit/SecretaryCockpit';
import { buildSecretaryCockpitSnapshot } from './cockpit/buildSecretaryCockpitSnapshot';
import { ReadyForShowDaySection } from './cockpit/ReadyForShowDaySection';
import { BeforeYouCanPublishSection } from './cockpit/BeforeYouCanPublishSection';
import { EntryStatusCard } from './cockpit/EntryStatusCard';
import { isPublishListCollapsed } from './cockpit/publishList';
import { useShowClassPaperwork } from './cockpit/useShowClassPaperwork';
import { FocusedClassResultsDataProvider } from './cockpit/FocusedClassResultsData';
import { ShowDeskToolPanel, type ShowDeskToolSection } from './ShowDeskToolsSheet';
import { ShowMapMessageHandlerDialog } from './ShowMapMessageHandlerDialog';
import { ShowMapMoveUpDialog } from './ShowMapMoveUpDialog';
import { useMoveUpTargets } from './useMoveUpTargets';
import { buildMoveUpClassLabeler, classIdsEnteredByDog } from './buildMoveUpTargets';
import { computeShowDeskPendingSignals } from './showDeskPendingSignals';
import { useShowDeskWaiting } from '@/features/waiting-for-you/useShowDeskWaiting';
import { getTrialTimezone } from '@/features/registries';
import { showIsNationals } from '@/features/registries/akcNationals';
import { RefusedScoresSection } from './refusedScores/RefusedScoresSection';
import { computeShowDeskStatus } from './showDeskStatus';
import { getRankedActions } from './showMapActions';
import { getClosedShowEntryBlock, isShowClosedForEntries } from './closedShowEntryBlock';
import { formatTrialLabel } from '@/pages/secretary/WaitlistManagementPage/trialLabel';
import { WaitlistSpotChoice } from './cockpit/WaitlistSpotChoice';
import { useWaitlistSpotPending } from './cockpit/waitlistSpotAnswerable';
import { resolveShowMapActionExecution } from './showMapActionExecution';
import { useShowMapWorkbenchState } from './useShowMapWorkbenchState';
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
}: ShowDeskPanelProps) {
  const location = useLocation();
  const state = useShowMapWorkbenchState({
    show,
    trials,
    classes,
    entries,
    showId: show.id,
    ...(scopeNow !== undefined && { scopeNow }),
    // Show Desk does not render the tree -- it renders the cockpit, and reads the
    // tree only for actions and counts. The 25-entry preview cap is a TREE-RENDERING
    // concern (the retired Show Map table), and applying it here silently truncated two
    // things: move-up was offered for a class's first 25 entries only, and the
    // attention count missed `review-entry` on every pending entry past the 25th.
    entryPreviewLimit: Number.POSITIVE_INFINITY,
  });
  const { tree, executor, navigateTo, effectiveScopeNow, runOrderAutoSort } = state;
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

  const waiting = useShowDeskWaiting({
    showId: show.id,
    entries: canManageShow ? putBackEntries : undefined,
    showEndDate: show.endDate,
    timeZone: trials.length > 0 ? getTrialTimezone(trials[0]) : null,
    enabled: canManageShow,
  });
  const waitlistPending = useWaitlistSpotPending(canManageShow ? waiting.waitlist : null);
  const pendingSignals = useMemo(
    () =>
      canManageShow
        ? computeShowDeskPendingSignals({
            showId: show.id,
            tree,
            entries,
            currentDate: effectiveScopeNow,
            waiting,
            trials,
          })
        : [],
    [canManageShow, effectiveScopeNow, entries, show.id, tree, trials, waiting]
  );
  const returnTo = `${location.pathname}${location.search}`;
  const trialLabelById = useMemo(
    () =>
      new Map(
        trials.map(trialItem => [
          trialItem.id,
          formatTrialLabel({
            name: /^trial\b/i.test(trialItem.trialNumber?.trim() ?? '')
              ? (trialItem.trialNumber ?? '').trim()
              : `Trial ${trialItem.trialNumber}`,
            date: trialItem.trialDate,
          }),
        ])
      ),
    [trials]
  );
  const trialRefs = useMemo(
    () =>
      trials.map(trialItem => ({
        id: trialItem.id,
        trialDate: trialItem.trialDate,
        registryId: trialItem.registryId,
      })),
    [trials]
  );
  // One class projection for paperwork fingerprints, shared with Reports -- never the camelCase
  // tree rows, which lack the facts a fingerprint includes (time limit, area count).
  const paperwork = useShowClassPaperwork({
    showId: show.id,
    trials: trialRefs,
    classes,
    entries,
    returnTo,
  });
  const {
    byClassId: paperworkByClassId,
    available: paperworkAvailable,
    hasPrintRecords,
  } = paperwork;
  // A class this laptop placed offline is finished (or reopened) before the server says so (MYK9-3162).
  const lifecycleOverrides = useLaptopClassLifecycles(show.id, entries);
  const snapshot = useMemo(
    () =>
      buildSecretaryCockpitSnapshot({
        showId: show.id,
        trials,
        classes,
        tree,
        pendingSignals,
        returnTo,
        now: effectiveScopeNow,
        paperworkByClassId,
        paperworkAvailable,
        hasPrintRecords,
        lifecycleOverrides,
      }),
    [
      classes,
      lifecycleOverrides,
      effectiveScopeNow,
      hasPrintRecords,
      paperworkAvailable,
      paperworkByClassId,
      pendingSignals,
      returnTo,
      show.id,
      tree,
      trials,
    ]
  );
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
  // readiness rows (entry status, publish steps, show-day checklist) follow them. Every row keeps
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
      {/* MYK9-3058: one answer to "can exhibitors enter?"; gone once the show-day work starts. */}
      {canManageShow && !publishListLast && (
        <EntryStatusCard
          show={show}
          trials={trials}
          classes={classes}
          now={effectiveScopeNow}
          judges={judges}
        />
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
