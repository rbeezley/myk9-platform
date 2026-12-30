import { buildClassDisambiguator } from '@/features/_shared/classLabel';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CLASS_STATUS } from '@myk9/core';

import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import { useShowEntryMethod } from '@/features/registration/useShowEntryMethod';
import { getTrialTimezone } from '@/features/registries';
import { useResultSubmissions } from '@/hooks/mutations/useResultSubmission';
import { trialResultsInAt } from '@/features/show-closeout/submissionTimes';
import {
  listShowIncidentCloseout,
  showIncidentCloseoutQueryKey,
} from '@/services/database/show-incidents';
import { summarizeShowIncidents } from '@/features/show-workbench/showIncidents';
import type { IncidentEntryOption } from '@/features/show-workbench/showIncidents';
import { useSecretaryTasks } from '@/hooks/queries/useSecretaryTasks';
import type { SecretaryTask } from '@/pages/secretary/SecretaryDashboardPage/types';
import type { SyncableTrialClass } from '@/store/trial-store-types';
import type { ShowWorkbenchClassSummary } from '@/features/show-workbench/showWorkbenchTypes';
import { useShowJudgesForChecks } from '@/features/publishing/useShowJudgesForChecks';
import { buildClassEntryBreakdowns } from '@/features/entry-operations/classEntryBreakdown';
import { isValidUUID } from '@/utils/validation';

import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';

import {
  classifyAttentionRead,
  combineAttentionReads,
} from '@/features/show-map/attentionReadState';

import { associateShowTrials } from './associateShowTrials';
import {
  EMPTY_ENTRIES,
  getShowDeskEntriesAvailability,
  tallyEntriesByClass,
  countSeatsByClass,
  useShowDeskEntryViews,
} from './showDeskEntryAvailability';
import { toIncidentEntryOption } from './showDeskIncidentEntryOptions';
import { useShowEntriesRefreshAfterWrite } from './useShowEntriesRefreshAfterWrite';
import { useShowDeskScheduleRead } from './useShowDeskScheduleRead';

/** Stable identities so a missing read does not remint an array each render. */
const EMPTY_INCIDENTS: Awaited<ReturnType<typeof listShowIncidentCloseout>> = [];
const EMPTY_TASKS: SecretaryTask[] = [];

/**
 * MYK9-3254: every read the secretary's show home is built from -- the show, its schedule,
 * entries, judges, incidents and tasks, shaped for the show map. Show Desk renders from it, and
 * the Needs attention tab reads the same data, so the two cannot count different things.
 * Moved out of ShowWorkbenchShowDeskPage unchanged.
 */
export function useShowDeskData(showId: string | undefined) {
  // MYK9-3076: while online, ask the server how this show takes entries so the offline desk has a confirmed answer.
  useShowEntryMethod(showId, Boolean(showId) && isValidUUID(showId ?? ''));
  const { show: currentShow, isLoading } = useFastShowDetails(showId);
  const {
    trials,
    trialClasses,
    hasConfirmedSnapshot: scheduleHasConfirmedSnapshot,
    readFailed: scheduleReadFailed,
    readPending: scheduleReadPending,
    retry: retrySchedule,
  } = useShowDeskScheduleRead();
  const {
    data: showEntriesData,
    isLoading: showEntriesLoading,
    isFetching: showEntriesFetching,
    isError: showEntriesIsError,
    refetch: refetchShowEntries,
  } = useSecretaryShowEntriesQuery(showId ?? '', Boolean(showId));
  const refreshAfterWrite = useShowEntriesRefreshAfterWrite(showId ?? '', refetchShowEntries);
  const showEntries = useMemo(() => showEntriesData ?? EMPTY_ENTRIES, [showEntriesData]);
  const { entriesKnown, entriesUnavailable } = getShowDeskEntriesAvailability({
    data: showEntriesData,
    isLoading: showEntriesLoading,
    isError: showEntriesIsError,
    isEnabled: Boolean(showId),
  });
  const { showMapEntries, putBackEntries } = useShowDeskEntryViews(showEntries);
  const submissionsQuery = useResultSubmissions(showId || '');
  const resultSubmissionsData = submissionsQuery.data;
  const resultSubmissions = useMemo(() => resultSubmissionsData ?? [], [resultSubmissionsData]);

  const entryTallies = useMemo(() => tallyEntriesByClass(showEntries), [showEntries]);
  const seatCounts = useMemo(() => countSeatsByClass(showEntries), [showEntries]);
  // Rows and trial pills show entered + pending (MYK9-943), only once read.
  const entryBreakdownByClassId = useMemo(
    () => (entriesKnown ? buildClassEntryBreakdowns(showEntries) : undefined),
    [entriesKnown, showEntries]
  );

  const associatedTrials = useMemo(() => associateShowTrials(trials, showId), [showId, trials]);

  const showClasses = useMemo<ShowWorkbenchClassSummary[]>(
    () =>
      associatedTrials.flatMap(trial => {
        const classes: SyncableTrialClass[] = trialClasses[trial.id] || [];
        // Words the stored name adds where two classes would read alike, e.g. Preliminary
        // (MYK9-3768): every Show Desk label is built from this `name`.
        const nameExtra = buildClassDisambiguator(classes);
        return classes.map(cls => ({
          id: cls.id,
          name: [`${cls.element} ${cls.level}`, nameExtra(cls)].filter(Boolean).join(' '),
          element: cls.element,
          level: cls.level,
          section: cls.section || '',
          judgeName: cls.judgeName || '',
          judgeId: cls.judgeId || undefined,
          judgeSignedOffAt: cls.judgeSignedOffAt ?? null,
          resultsReleasedAt: cls.resultsReleasedAt ?? null,
          resultsVerifiedAt: cls.resultsVerifiedAt ?? null,
          scoresOnPaper: cls.scoresOnPaper ?? null,
          trialId: trial.id,
          time: cls.startTime || '',
          revisedExpectedStart: cls.revisedExpectedStart ?? null,
          actualStartTime: cls.actualStartTime,
          actualFinishTime: cls.actualFinishTime,
          displayOrder: cls.displayOrder,
          status: cls.status || CLASS_STATUS.SCHEDULED,
          entryCount: entriesKnown ? (entryTallies.get(cls.id)?.total ?? 0) : null,
          seatCount: entriesKnown ? (seatCounts.get(cls.id) ?? 0) : null,
          scoredCount: entriesKnown ? (entryTallies.get(cls.id)?.scored ?? 0) : null,
          runListCount: entriesKnown ? (entryTallies.get(cls.id)?.runList ?? 0) : null,
          trialDate: trial.trialDate || '',
          timezone: getTrialTimezone(trial),
          trialNumber: trial.trialNumber || '',
          trialName: trial.name || '',
        }));
      }),
    [associatedTrials, entriesKnown, entryTallies, seatCounts, trialClasses]
  );

  // The show-map readiness stamp: sent or marked submitted, never an undone record.
  const showMapTrials = useMemo(
    () =>
      associatedTrials.map(trial => ({
        ...trial,
        resultSubmittedAt: trialResultsInAt(resultSubmissions, trial),
      })),
    [associatedTrials, resultSubmissions]
  );

  // MYK9-3285: one judges read for display and for publishing checks, shared with Entry Forms.
  const {
    judges: effectiveJudges,
    forChecks: judgesForChecks,
    loading: judgesLoading,
  } = useShowJudgesForChecks(showId, currentShow?.assignedJudges, showClasses);

  const incidentEntryOptions = useMemo(() => {
    const classById = new Map(showClasses.map(cls => [cls.id, cls]));
    return showMapEntries
      .map(entry => toIncidentEntryOption(entry, classById))
      .filter((entry): entry is IncidentEntryOption => entry !== null);
  }, [showClasses, showMapEntries]);

  // INTENT: Urgent or reportable incidents surface themselves (attentionLabel: a
  // badge on the tool's Actions row and the attention badge on the header
  // trigger) instead of waiting silently while the secretary handles a crisis.
  const incidentsQuery = useQuery({
    queryKey: showIncidentCloseoutQueryKey(showId ?? ''),
    queryFn: () => listShowIncidentCloseout(showId ?? ''),
    enabled: Boolean(showId),
  });
  const closeoutIncidentsData = incidentsQuery.data;
  const closeoutIncidents = useMemo(
    () => closeoutIncidentsData ?? EMPTY_INCIDENTS,
    [closeoutIncidentsData]
  );
  const incidentsKnown = closeoutIncidentsData !== undefined;
  const incidentSummary = useMemo(
    () => summarizeShowIncidents(closeoutIncidents),
    [closeoutIncidents]
  );
  const incidentAttentionLabel = useMemo(() => {
    if (incidentSummary.urgentCount > 0) {
      return `${incidentSummary.urgentCount} urgent`;
    }
    if (incidentSummary.reportableCount > 0) {
      return `${incidentSummary.reportableCount} reportable`;
    }
    return undefined;
  }, [incidentSummary]);

  // Aggregate every attention-worthy tool into one ambient signal for the
  // Actions trigger badge. Without this, open tasks were invisible until the
  // secretary opened a tool. Tasks share the React Query cache with TasksNotesCard.
  const tasksQuery = useSecretaryTasks(showId);
  const showTasksData = tasksQuery.data;
  const isOnline = useIsOnline();
  const showTasks = useMemo(() => showTasksData ?? EMPTY_TASKS, [showTasksData]);
  /**
   * `null` when the tasks read did not succeed. Both this and the incident
   * count feed the Actions trigger badge, which is the secretary's only "is
   * anything waiting?" glance -- so an unread source has to withhold the
   * count rather than contribute a zero to it.
   */
  const tasksOpenCount = useMemo(
    () =>
      showTasksData === undefined
        ? null
        : showTasks.filter((task: SecretaryTask) => task.status !== 'done').length,
    [showTasks, showTasksData]
  );
  // A read that failed its last refresh still has rows to show, but a count built from it is a floor.
  const readsStale =
    (incidentsKnown && !isQueryCurrent(incidentsQuery, isOnline)) ||
    (showTasksData !== undefined && !isQueryCurrent(tasksQuery, isOnline)) ||
    (entriesKnown && showEntriesIsError) ||
    (scheduleHasConfirmedSnapshot && scheduleReadFailed) ||
    // Sent results decide which classes still need closing out; an unread history is a floor.
    (Boolean(showId) &&
      !submissionsQuery.isFetching &&
      !isQueryCurrent(submissionsQuery, isOnline));
  // MYK9-3254: every read the count is built from settles through one rule; any pending read
  // holds the tab's count.
  const { pending: readsPending } = combineAttentionReads([
    classifyAttentionRead({ hasData: !isLoading, isFetching: isLoading, isError: false }),
    classifyAttentionRead({
      hasData: scheduleHasConfirmedSnapshot,
      isFetching: scheduleReadPending,
      isError: scheduleReadFailed,
    }),
    classifyAttentionRead({
      hasData: showEntriesData !== undefined,
      isFetching: showEntriesFetching,
      isError: showEntriesIsError,
    }),
    classifyAttentionRead({
      hasData: incidentsKnown,
      isFetching: incidentsQuery.isFetching,
      isError: incidentsQuery.isError,
    }),
    classifyAttentionRead({
      hasData: showTasksData !== undefined,
      isFetching: tasksQuery.isFetching,
      isError: tasksQuery.isError,
    }),
    classifyAttentionRead({
      hasData: resultSubmissionsData !== undefined,
      isFetching: submissionsQuery.isFetching,
      isError: submissionsQuery.isError,
      enabled: Boolean(showId),
    }),
    classifyAttentionRead({
      hasData: !judgesLoading,
      isFetching: judgesLoading,
      isError: false,
    }),
  ]);
  // Unread sent-results history: classes already sent would read as still to close out.
  const resultsHistoryUnread = Boolean(showId) && resultSubmissionsData === undefined;
  return {
    readsStale,
    resultsHistoryUnread,
    readsPending,
    currentShow,
    isLoading,
    scheduleHasConfirmedSnapshot,
    scheduleReadFailed,
    scheduleReadPending,
    retrySchedule,
    showEntriesLoading,
    showEntriesIsError,
    refetchShowEntries,
    refreshAfterWrite,
    showEntries,
    entriesKnown,
    entriesUnavailable,
    showMapEntries,
    associatedTrials,
    putBackEntries,
    entryBreakdownByClassId,
    showClasses,
    showMapTrials,
    effectiveJudges,
    judgesForChecks,
    incidentEntryOptions,
    incidentsKnown,
    incidentSummary,
    incidentAttentionLabel,
    tasksOpenCount,
  };
}
