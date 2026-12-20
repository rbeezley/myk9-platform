import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CLASS_STATUS } from '@myk9/core';

import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import { useShowJudges } from '@/hooks/queries/useShowJudges';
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
import { resolveOverviewJudgesWithRoster } from '@/components/shows/overview/overviewJudges';
import { buildClassEntryBreakdowns } from '@/features/entry-operations/classEntryBreakdown';
import { isValidUUID } from '@/utils/validation';

import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';

import { associateShowTrials } from './associateShowTrials';
import {
  EMPTY_ENTRIES,
  getShowDeskEntriesAvailability,
  tallyEntriesByClass,
  useShowDeskEntryViews,
} from './showDeskEntryAvailability';
import { toIncidentEntryOption } from './showDeskIncidentEntryOptions';
import { useShowEntriesRefreshAfterWrite } from './useShowEntriesRefreshAfterWrite';
import { useShowDeskScheduleRead } from './useShowDeskScheduleRead';

/** Stable identities so a missing read does not remint an array each render. */
const EMPTY_INCIDENTS: Awaited<ReturnType<typeof listShowIncidentCloseout>> = [];
const EMPTY_TASKS: SecretaryTask[] = [];
const EMPTY_ROSTER: NonNullable<ReturnType<typeof useShowJudges>['data']> = [];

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
  const judgeRosterQuery = useShowJudges(showId);
  const showJudgeRoster = judgeRosterQuery.data ?? EMPTY_ROSTER;
  const { data: resultSubmissions = [] } = useResultSubmissions(showId || '');

  const entryTallies = useMemo(() => tallyEntriesByClass(showEntries), [showEntries]);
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
        return classes.map(cls => ({
          id: cls.id,
          name: `${cls.element} ${cls.level}`,
          element: cls.element,
          level: cls.level,
          section: cls.section || '',
          judgeName: cls.judgeName || '',
          judgeId: cls.judgeId || undefined,
          judgeSignedOffAt: cls.judgeSignedOffAt ?? null,
          resultsReleasedAt: cls.resultsReleasedAt ?? null,
          scoresOnPaper: cls.scoresOnPaper ?? null,
          trialId: trial.id,
          time: cls.startTime || '',
          revisedExpectedStart: cls.revisedExpectedStart ?? null,
          actualStartTime: cls.actualStartTime,
          actualFinishTime: cls.actualFinishTime,
          displayOrder: cls.displayOrder,
          status: cls.status || CLASS_STATUS.SCHEDULED,
          entryCount: entriesKnown ? (entryTallies.get(cls.id)?.total ?? 0) : null,
          scoredCount: entriesKnown ? (entryTallies.get(cls.id)?.scored ?? 0) : null,
          runListCount: entriesKnown ? (entryTallies.get(cls.id)?.runList ?? 0) : null,
          trialDate: trial.trialDate || '',
          timezone: getTrialTimezone(trial),
          trialNumber: trial.trialNumber || '',
          trialName: trial.name || '',
        }));
      }),
    [associatedTrials, entriesKnown, entryTallies, trialClasses]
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

  const effectiveJudges = useMemo(
    () =>
      resolveOverviewJudgesWithRoster(currentShow?.assignedJudges, showJudgeRoster, showClasses),
    [currentShow?.assignedJudges, showClasses, showJudgeRoster]
  );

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
        : showTasks.filter((task: SecretaryTask) => task.status === 'todo').length,
    [showTasks, showTasksData]
  );
  // A read that failed its last refresh still has rows to show, but a count built from it is a floor.
  const readsStale =
    (incidentsKnown && !isQueryCurrent(incidentsQuery, isOnline)) ||
    (showTasksData !== undefined && !isQueryCurrent(tasksQuery, isOnline)) ||
    (entriesKnown && showEntriesIsError) ||
    (scheduleHasConfirmedSnapshot && scheduleReadFailed);
  // MYK9-3285 (Codex round 3): a roster that is loading, failed or stale is not "no judges".
  // Publishing checks read the judges only when this holds; otherwise judge facts stay unchecked.
  const judgeRosterCurrent = isQueryCurrent(judgeRosterQuery, isOnline);
  return {
    readsStale,
    judgeRosterCurrent,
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
    incidentEntryOptions,
    incidentsKnown,
    incidentSummary,
    incidentAttentionLabel,
    tasksOpenCount,
  };
}
