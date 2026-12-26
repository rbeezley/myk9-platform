import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { ShowCloseoutSummary } from '@/features/show-workbench/ShowCloseoutSummary';
import { CloseOutShowAction } from '@/features/show-workbench/CloseOutShowAction';
import {
  buildCloseoutReadiness,
  isShowClosedOut,
} from '@/features/show-workbench/showCloseOutShow';
import { ShowDeskEntriesUnavailable } from './ShowDeskEntriesUnavailable';
import { ShowDeskEntriesFailed } from './ShowDeskEntriesFailed';
import {
  ShowDeskScheduleRefreshWarning,
  ShowDeskScheduleUnavailable,
} from './ShowDeskScheduleReadState';
import { useResultsTabData } from '@/features/results-tab/useResultsTabData';
import { useShowCloseoutInputs } from './useShowCloseoutInputs';
import { ShowDeskPaymentsOnDevice } from '@/features/payments/deskPayments/ShowDeskPaymentsOnDevice';
import {
  deskPaymentTallyCount,
  useShowDeskPaymentTally,
} from '@/features/payments/deskPayments/useShowDeskPaymentTally';

/**
 * Results step 3, "Close the show" (MYK9-954). Show Day's closeout tool moved
 * here so the end of the show sits after Review & release and Submit to
 * registry. The summary and the close action are mounted unchanged; the
 * tool's Results / Reports / Submit shortcut buttons were dropped because this
 * page is Results.
 */
export default function ShowCloseStep() {
  const params = useParams<{ showId?: string; id?: string }>();
  const showId = params.showId ?? params.id;
  const inputs = useShowCloseoutInputs(showId);
  // MYK9-2480: payments saved on this device are listed from the device alone, above every read
  // below that can fail, so the Show Desk line always lands on them.
  const deskTally = useShowDeskPaymentTally(showId);
  // Not read yet: no line (it settles in a moment); unreadable: a "could not read" concern.
  const deskPayments =
    deskTally.status === 'loading' ? undefined : deskPaymentTallyCount(deskTally);
  const deskPaymentsList = showId ? (
    <ShowDeskPaymentsOnDevice showId={showId} payerByForm={inputs.payerByForm} />
  ) : null;
  const { flaggedPulls } = inputs;
  // The Finish list's own rows (posted, printed, initials), so this step lists the same lines
  // (MYK9-2810).
  const results = useResultsTabData(showId ?? '');
  const { show, schedule } = inputs;
  // The chip above the close card counts the same lines the card lists, so it never says "Ready to
  // close" over them (MYK9-1945). A closed show has no lines left to warn about.
  const { classes, trials, entries, incidents, submissions, scoreChanges, paymentDue } = inputs;
  const openLineCount = useMemo(
    () =>
      show && isShowClosedOut(show.status)
        ? 0
        : buildCloseoutReadiness({
            classes,
            trials,
            entries,
            incidents,
            submissions,
            scoreChanges,
            flaggedPulls,
            paymentDue,
            deskPayments,
            resultsRows: results.rows,
            resultsState: results.readState,
          }).concerns.length,
    [
      classes,
      deskPayments,
      entries,
      flaggedPulls,
      incidents,
      paymentDue,
      results.readState,
      results.rows,
      scoreChanges,
      show,
      submissions,
      trials,
    ]
  );
  const retrySchedule = () => void schedule.retry();

  if (inputs.showLoading || !show || inputs.entriesLoading) {
    return (
      <div className="space-y-4">
        {deskPaymentsList}
        <LoadingSkeleton variant="cards" count={2} />
      </div>
    );
  }

  if (!schedule.hasConfirmedSnapshot && (schedule.readFailed || schedule.readPending)) {
    return (
      <div className="space-y-4">
        {deskPaymentsList}
        <ShowDeskScheduleUnavailable
          hasConfirmedSnapshot={schedule.hasConfirmedSnapshot}
          readFailed={schedule.readFailed}
          readPending={schedule.readPending}
          onRetry={retrySchedule}
        />
      </div>
    );
  }

  // Same rule as Show Day: with no entries read, a closeout would state counts
  // and readiness it never read.
  if (inputs.entriesFailed) {
    return (
      <div className="space-y-4">
        {deskPaymentsList}
        <ShowDeskEntriesFailed
          pausedWhat="The counts for closing the show are"
          onRetry={inputs.retryEntries}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {deskPaymentsList}
      <ShowDeskScheduleRefreshWarning
        hasConfirmedSnapshot={schedule.hasConfirmedSnapshot}
        readFailed={schedule.readFailed}
        onRetry={retrySchedule}
      />
      {inputs.entriesUnavailable && <ShowDeskEntriesUnavailable onRetry={inputs.retryEntries} />}
      <ShowCloseoutSummary
        showId={show.id}
        entries={inputs.entries}
        deskWindow={inputs.deskWindow}
        flaggedPulls={flaggedPulls}
        paymentDue={inputs.paymentDue}
        openLineCount={openLineCount}
        deskPaymentsOnDevice={deskPayments}
      />
      <CloseOutShowAction
        show={{ id: show.id, status: show.status }}
        trials={inputs.trials}
        classes={inputs.classes}
        entries={inputs.entries}
        incidents={inputs.incidents}
        submissions={inputs.submissions}
        scoreChanges={inputs.scoreChanges}
        flaggedPulls={flaggedPulls}
        paymentDue={inputs.paymentDue}
        deskPayments={deskPayments}
        resultsRows={results.rows}
        resultsState={results.readState}
      />
    </div>
  );
}
