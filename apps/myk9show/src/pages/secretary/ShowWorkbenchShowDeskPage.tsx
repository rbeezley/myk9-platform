import { lazy, Suspense, useMemo } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { useShowStore } from '@/store/showStore';
import { useShowSettings } from '@/hooks/queries/useShowSettingsDatabase';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { trialSecretaryOnlyReason } from '@/features/actions/trialSecretaryAccess';
import { useShowDeskToolsRegistration } from '@/features/actions/pageEditTarget';
import { TrialSecretaryAccessProvider } from '@/features/actions/TrialSecretaryAccessContext';
import { ShowAccessCodesCard } from '@/components/secretary/ShowAccessCodesCard';
import { ShowJudgeSuppliesTool } from '@/features/judge-supplies/ShowJudgeSuppliesTool';
import { LunchOrdersTool } from '@/features/lunch-orders/LunchOrdersTool';
import { IncidentLogCard } from '@/features/show-workbench/IncidentLogCard';
import { TasksNotesCard } from '@/features/show-workbench/TasksNotesCard';
import { VolunteersCard } from '@/features/show-workbench/VolunteersCard';
import {
  getCheckInDeskHref,
  getRetiredPeopleAtShowRedirect,
} from '@/components/entries/management/checkInDesk/checkInDeskRoutes';
import { SelfCheckinTool } from '@/features/show-workbench/SelfCheckinTool';
import type { ShowDeskToolSection } from '@/features/show-map/ShowDeskToolsSheet';
import { ShowDeskEntriesUnavailable } from './ShowDeskEntriesUnavailable';
import { ShowDeskEntriesFailed } from './ShowDeskEntriesFailed';
import { isValidUUID } from '@/utils/validation';
import {
  ShowDeskScheduleRefreshWarning,
  ShowDeskScheduleUnavailable,
} from './ShowDeskScheduleReadState';
import { computeShowDeskActionable } from '@/features/show-map/showDeskActionable';
import { useShowDeskData } from './useShowDeskData';
import { filterShowDeskTools } from './showDeskToolSwitches';
import { buildShowDeskDoorTools } from './showDeskDoorTools';
import { AttentionCountPublisher } from '@/features/show-map/AttentionCountPublisher';

const ShowDeskToolPanel = lazy(() =>
  import('@/features/show-map/ShowDeskToolsSheet').then(module => ({
    default: module.ShowDeskToolPanel,
  }))
);
const ShowDeskPanel = lazy(() => import('@/features/show-map/ShowDeskPanel'));

/** The retired `?tool=people-at-show` link lands on Entry Forms' Check-in desk (MYK9-1690). */
export function ShowWorkbenchShowDeskPage() {
  const params = useParams<{ showId?: string; id?: string }>();
  const [searchParams] = useSearchParams();
  const showId = params.showId ?? params.id;
  const checkInDeskHref = showId ? getRetiredPeopleAtShowRedirect(showId, searchParams) : null;
  if (checkInDeskHref) return <Navigate to={checkInDeskHref} replace />;
  return <ShowWorkbenchShowDeskBody />;
}

/**
 * The secretary's show home: the manager Overview at `/shows/:id` (MYK9-955),
 * which absorbed Show Day and Setup (MYK9-957).
 */
function ShowWorkbenchShowDeskBody() {
  const params = useParams<{ showId?: string; id?: string }>();
  const showId = params.showId ?? params.id;
  const {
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
    entriesUnavailable,
    showMapEntries,
    associatedTrials,
    putBackEntries,
    entryBreakdownByClassId,
    showClasses,
    showMapTrials,
    effectiveJudges,
    incidentEntryOptions,
    incidentAttentionLabel,
    incidentsKnown,
    incidentSummary,
    entriesKnown,
    tasksOpenCount,
    readsStale,
    readsPending,
    resultsHistoryUnread,
    judgesForChecks,
  } = useShowDeskData(showId);
  const attentionExtras = useMemo(
    () => ({
      incidentReportableCount: incidentsKnown ? incidentSummary.reportableCount : null,
      tasksOpenCount,
      resultsHistoryUnread,
    }),
    [incidentSummary.reportableCount, incidentsKnown, resultsHistoryUnread, tasksOpenCount]
  );
  // "May this viewer OPERATE this show?" — strictly narrower than "may they
  // manage it". Volunteers routes into a `ProtectedRoute(SECRETARY |
  // SITE_ADMIN)` path (`/secretary/volunteers`), so for a club admin — whom
  // MYK9-630 phase 3 puts on this tab — it was an enabled button that dead-ended
  // on a bare "You don't have permission to access this page." wall. Same gate
  // and same one-line reason the header Actions menu uses, so the two doors to
  // one action cannot disagree.
  const manageScope = useShowManageScope(showId);
  const secretaryOnlyReason = trialSecretaryOnlyReason(manageScope);
  // The order inside each group is the order in the sheet (MYK9-954).
  const allShowDeskTools = useMemo<ShowDeskToolSection[]>(() => {
    if (!currentShow) return [];

    const doors = buildShowDeskDoorTools(currentShow.id);
    return [
      {
        id: 'check-in-desk',
        group: 'show-day',
        title: 'Check-in desk',
        summary: 'Look up exhibitors by name, dog or armband and check them in',
        // A door only: the header row goes to Entry Forms' Check-in desk, so there is no panel body.
        href: getCheckInDeskHref({ showId: currentShow.id }),
        content: null,
      },
      {
        id: 'self-checkin',
        group: 'show-day',
        title: 'Self check-in',
        summary: 'Control exhibitor self check-in by show, trial, or class',
        layout: 'wide',
        content: (
          <SelfCheckinTool
            showId={currentShow.id}
            trials={associatedTrials}
            classes={showClasses.map(cls => ({
              id: cls.id,
              trialId: cls.trialId,
              element: cls.element,
              level: cls.level,
              section: cls.section,
            }))}
          />
        ),
      },
      {
        id: 'access-codes',
        group: 'show-day',
        title: 'Access codes',
        summary: 'Share judge and ringside entry codes',
        content: (
          <ShowAccessCodesCard
            showId={currentShow.id}
            showName={currentShow.name}
            showDate={currentShow.startDate}
            showEndDate={currentShow.endDate}
            canLoadCodes
            canRegenerate
            inPanel
          />
        ),
      },
      doors.messageExhibitors,
      doors.sentMessages,
      doors.emailDelivery,
      doors.entryFees,
      doors.entryLimits,
      {
        id: 'volunteers',
        group: 'show-logistics',
        title: 'Volunteers',
        summary: 'Track helper assignments and gaps',
        // Its only content is a link, so the Actions row goes straight there (MYK9-1262).
        // `/secretary/volunteers` is secretary-only; the row greys with the same reason.
        href: `/secretary/volunteers?showId=${encodeURIComponent(currentShow.id)}`,
        ...(secretaryOnlyReason !== undefined && { disabledReason: secretaryOnlyReason }),
        content: <VolunteersCard showId={currentShow.id} disabledReason={secretaryOnlyReason} />,
      },
      {
        id: 'lunch-orders',
        group: 'show-logistics',
        title: 'Lunch orders',
        summary: 'Plan lunch for everyone working each day',
        // Planning only: no attentionLabel, and nothing here feeds the Actions badge (MYK9-1694).
        content: <LunchOrdersTool showId={currentShow.id} trials={associatedTrials} />,
      },
      {
        id: 'judge-supplies',
        group: 'show-logistics',
        title: 'Judge supplies',
        summary: 'Set what each judge is handed, once for the whole show',
        content: (
          <ShowJudgeSuppliesTool
            showId={currentShow.id}
            organization={currentShow.organization}
            trials={associatedTrials}
          />
        ),
      },
      {
        id: 'tasks-notes',
        group: 'show-logistics',
        title: 'Tasks and notes',
        summary: 'Keep show-specific reminders together',
        // Same value the trigger sums, so the row can never disagree with the badge. Routine
        // work: the label is a count only and the tone stays calm (urgent is incidents only).
        ...(tasksOpenCount !== null &&
          tasksOpenCount > 0 && {
            attentionLabel: `${tasksOpenCount} open`,
            attentionTone: 'routine' as const,
          }),
        content: <TasksNotesCard showId={currentShow.id} clubId={currentShow.clubId} />,
      },
      {
        id: 'incident-log',
        group: 'show-logistics',
        title: 'Incident log',
        summary: 'Record incidents while details are fresh',
        ...(incidentAttentionLabel !== undefined && {
          attentionLabel: incidentAttentionLabel,
        }),
        content: (
          <IncidentLogCard
            showId={currentShow.id}
            entries={incidentEntryOptions}
            judges={effectiveJudges.map(judge => ({
              id: judge.judgeId,
              name: judge.judgeName,
              personId: isValidUUID(judge.judgeId.trim()) ? judge.judgeId.trim() : null,
            }))}
          />
        ),
      },
    ];
  }, [
    associatedTrials,
    currentShow,
    effectiveJudges,
    incidentAttentionLabel,
    incidentEntryOptions,
    showClasses,
    secretaryOnlyReason,
    tasksOpenCount,
  ]);

  // MYK9-1685: "This show uses…" switches hide a tool's row (never its data). The replica row is
  // read first so a flip shows at once; an unknown value (still loading, read failed) keeps the row.
  const replicaShow = useShowStore(state =>
    currentShow ? state.shows.find(candidate => candidate.id === currentShow.id) : undefined
  );
  const showSettings = useShowSettings(currentShow?.id ?? null);
  const showDeskTools = useMemo(
    () =>
      filterShowDeskTools(allShowDeskTools, {
        selfCheckin: showSettings.data?.selfCheckinEnabled,
        deviceScoring: replicaShow?.usesDeviceScoring ?? currentShow?.usesDeviceScoring,
        volunteers: replicaShow?.usesVolunteers ?? currentShow?.usesVolunteers,
      }),
    [allShowDeskTools, currentShow, replicaShow, showSettings.data?.selfCheckinEnabled]
  );

  // Which body this page renders. The early returns below and the header registration read the
  // SAME booleans, so the Actions menu never offers a `?tool=` row while no panel exists.
  const deskLoading = isLoading || !currentShow;
  const scheduleUnavailable =
    !scheduleHasConfirmedSnapshot && (scheduleReadFailed || scheduleReadPending);
  // Settled, no data, no error: the read never happened (paused offline, or
  // disabled). Everything below derives from `showEntries`, so rendering the
  // desk here would state a zero it never read -- the exact thing the copy in
  // both these branches promises not to do.
  const entriesFailed = showEntriesIsError && showEntries.length === 0;
  const deskRenders = !deskLoading && !showEntriesLoading && !scheduleUnavailable && !entriesFailed;

  // Switched-off tools leave the Actions menu only: the panel still resolves every id, so an
  // existing `?tool=` deep link (Reports, Class Settings) keeps opening its tool.
  // The header Actions menu lists these tools and carries their attention badge while this
  // page is mounted, for the viewer who manages the show (the gate `useCurrentActions` uses)
  // and only while the desk body, which owns the panel, is on screen.
  // MYK9-3254: the combined count moved to the Needs Attention tab. The header keeps only the
  // loud signal, an incident that needs follow-up (and `?` when incidents could not be read).
  const headerAttention = useMemo(
    () =>
      computeShowDeskActionable({
        incidentReportableCount: incidentsKnown ? incidentSummary.reportableCount : null,
        tasksOpenCount: 0,
      }),
    [incidentSummary.reportableCount, incidentsKnown]
  );
  useShowDeskToolsRegistration(
    showDeskTools,
    headerAttention,
    manageScope.status === 'resolved' && manageScope.canManage && deskRenders,
    currentShow?.id
  );

  // MYK9-3254: one tool panel for every state of this page, so a half-written incident or task
  // survives the schedule or entries recovering (a panel per state would remount and drop it).
  // Until the desk renders only the two tools Needs Attention links to are offered; they read
  // their own data, so they work while the schedule or entries could not be read.
  const toolPanelTools = deskRenders
    ? allShowDeskTools
    : allShowDeskTools.filter(tool => tool.id === 'incident-log' || tool.id === 'tasks-notes');

  const renderBody = () => {
    if (deskLoading || !currentShow) {
      return <LoadingSkeleton variant="cards" count={2} />;
    }

    if (showEntriesLoading) {
      return <LoadingSkeleton variant="cards" count={2} />;
    }

    if (scheduleUnavailable) {
      return (
        <ShowDeskScheduleUnavailable
          hasConfirmedSnapshot={scheduleHasConfirmedSnapshot}
          readFailed={scheduleReadFailed}
          readPending={scheduleReadPending}
          onRetry={() => void retrySchedule()}
        />
      );
    }

    if (entriesFailed) {
      return (
        <ShowDeskEntriesFailed
          pausedWhat="Entry counts and the Check-in desk are"
          onRetry={() => void refetchShowEntries()}
        />
      );
    }

    return (
      <Suspense fallback={<LoadingSkeleton variant="cards" count={2} />}>
        <ShowDeskScheduleRefreshWarning
          hasConfirmedSnapshot={scheduleHasConfirmedSnapshot}
          readFailed={scheduleReadFailed}
          onRetry={() => void retrySchedule()}
        />
        {entriesUnavailable && (
          <ShowDeskEntriesUnavailable onRetry={() => void refetchShowEntries()} />
        )}
        <ShowDeskPanel
          show={currentShow}
          trials={showMapTrials}
          classes={showClasses}
          entries={showMapEntries}
          canManageShow
          entryBreakdownByClassId={entryBreakdownByClassId}
          onRefreshEntries={refreshAfterWrite}
          putBackEntries={putBackEntries}
          judges={judgesForChecks}
          attentionExtras={attentionExtras}
          attentionStale={readsStale}
          attentionPending={readsPending}
          attentionUnread={!scheduleHasConfirmedSnapshot || showEntriesLoading || !entriesKnown}
          scheduleUnread={!scheduleHasConfirmedSnapshot}
          scheduleFailed={!scheduleHasConfirmedSnapshot && !scheduleReadPending}
        />
      </Suspense>
    );
  };

  return (
    // The whole Show Day surface carries one answer to "may this viewer operate
    // the show?", so the cockpit body deep inside `ShowDeskPanel` can grey its
    // one secretary-only action without four layers of prop threading.
    <TrialSecretaryAccessProvider reason={secretaryOnlyReason}>
      {renderBody()}
      {/* The tab count has exactly one publisher at a time: the panel publishes from its own snapshot
          once the desk renders; until then (or when the schedule or entries could not be read) this
          does, so a failed read still shows "?" or "N+". The shell skips Show Desk. */}
      {!deskRenders && currentShow && <AttentionCountPublisher show={currentShow} />}
      <Suspense fallback={null}>
        <ShowDeskToolPanel tools={toolPanelTools} />
      </Suspense>
    </TrialSecretaryAccessProvider>
  );
}
