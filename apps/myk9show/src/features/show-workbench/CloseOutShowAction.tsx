import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  replicatedClassesTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';
import {
  buildCloseoutReadiness,
  isShowClosedOut,
  selectCloseoutCascadeTargets,
  type CloseoutClassSummary,
  type CloseoutShowSummary,
  type CloseoutTrialSummary,
  type ResultSubmissionSummary,
} from './showCloseOutShow';
import type { ResultsTabReadState } from '@/features/results-tab/useResultsTabData';
import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ScoreChangeRead } from '@/features/show-closeout/whatIsLeft';
import type { CloseConcern } from '@/features/show-closeout/closeConcerns';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import { getShowPaymentDueHref } from '@/features/entry-operations/entryAttentionRoutes';
import { saveClosedOpenLines } from '@/services/database/showCloseNotes';
import type { ClosedOpenLine } from './showCloseNotes';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import {
  clearPendingCloseNote,
  queuePendingCloseNote,
  readPendingCloseNote,
} from './pendingCloseNotes';
import { ReopenShowAction } from './ReopenShowAction';
import { canCloseShowStatus } from './reopenShow';
import { getCheckInDeskHref } from '@/components/entries/management/checkInDesk/checkInDeskRoutes';
import type { ShowDayReconciliationEntry } from './showDayReconciliationSummary';
import type { ShowIncidentSummary } from './showIncidents';

interface CloseOutShowActionProps {
  show: CloseoutShowSummary;
  trials: CloseoutTrialSummary[];
  classes: CloseoutClassSummary[];
  entries: ShowDayReconciliationEntry[];
  incidents: Pick<ShowIncidentSummary, 'reportableCount' | 'urgentCount'> | null;
  submissions: readonly ResultSubmissionSummary[] | null;
  scoreChanges?: ScoreChangeRead | undefined;
  /** The close step's one flag read, shared with the summary card and the Finish list (MYK9-2180). */
  flaggedPulls: CloseoutFlaggedPulls;
  /** Entry forms with payment due, from the same entries read (MYK9-2552). Absent: not listed. */
  paymentDue?: PaymentDueRead | undefined;
  /** The Finish list's rows, for its release lines (MYK9-2810). */
  resultsRows?: readonly ResultsClassRow[] | undefined;
  /** Whether `resultsRows` could be read (loading and failed list their own concern). */
  resultsState?: ResultsTabReadState | undefined;
}

/**
 * One close concern; a flag the Check-in desk has not confirmed links there (MYK9-2145), when the
 * desk can list at least one of them. A failed read, or flags only this step lists, link nowhere
 * (MYK9-2180).
 */
function ConcernItem({
  concern,
  showId,
  deskLink,
  paymentDueLink,
}: {
  concern: CloseConcern;
  showId: string;
  /** The Check-in desk can resolve at least one flag (MYK9-2180); else the text names the list. */
  deskLink: boolean;
  /** Payments were read, so the forms that owe money can be listed (MYK9-2552). */
  paymentDueLink: boolean;
}) {
  // MYK9-2552: forms that owe money link to the Entries list's Payment due queue, which lists them.
  const link =
    concern.kind === 'flagged-pulls' && deskLink
      ? { to: getCheckInDeskHref({ showId }), text: 'Open the Check-in desk' }
      : concern.kind === 'payment-due' && paymentDueLink
        ? { to: getShowPaymentDueHref(showId), text: 'Open payment due' }
        : null;
  if (!link) return <li>{concern.text}</li>;
  return (
    <li>
      {concern.text}{' '}
      <Link
        to={link.to}
        className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4"
      >
        {link.text}
      </Link>
    </li>
  );
}

export function CloseOutShowAction({
  show,
  trials,
  classes,
  entries,
  incidents,
  submissions,
  scoreChanges,
  flaggedPulls,
  paymentDue,
  resultsRows,
  resultsState,
}: CloseOutShowActionProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useIsOnline();
  // S7: the list of what was still open, kept on this device until the server has it.
  const [pendingNote, setPendingNote] = useState(() => readPendingCloseNote(show.id));
  const [sendingNote, setSendingNote] = useState(false);

  const readiness = useMemo(
    () =>
      buildCloseoutReadiness({
        classes,
        trials,
        entries,
        incidents,
        submissions,
        scoreChanges,
        flaggedPulls,
        paymentDue,
        resultsRows,
        resultsState,
      }),
    [
      classes,
      entries,
      flaggedPulls,
      incidents,
      paymentDue,
      resultsRows,
      resultsState,
      scoreChanges,
      submissions,
      trials,
    ]
  );
  const targets = useMemo(
    () => selectCloseoutCascadeTargets({ show, trials, classes }),
    [classes, show, trials]
  );
  const showClosed = isShowClosedOut(show.status);
  const deskLink = flaggedPulls.status === 'read' && flaggedPulls.deskResolvable;
  const paymentDueLink = paymentDue?.status === 'read';

  // One sender at a time: the close, the reconnect effect and "Send now" all go through here, so a
  // list is never sent twice at once and a late failure cannot contradict an earlier success.
  const sendingRef = useRef(false);
  // The in-memory copy covers storage that is blocked or full, so a close still sends its list.
  const memoryNoteRef = useRef<ClosedOpenLine[] | null>(null);
  const sendPendingNote = useCallback(async (): Promise<boolean> => {
    const lines = readPendingCloseNote(show.id) ?? memoryNoteRef.current;
    if (!lines) return true;
    if (sendingRef.current) return true;
    sendingRef.current = true;
    setSendingNote(true);
    try {
      await saveClosedOpenLines(show.id, lines);
      clearPendingCloseNote(show.id);
      memoryNoteRef.current = null;
      setPendingNote(null);
      return true;
    } catch {
      // It stays queued; the card keeps saying it is still to send.
      return false;
    } finally {
      sendingRef.current = false;
      setSendingNote(false);
    }
  }, [show.id]);

  // A different show's Close step reads that show's own unsent list.
  useEffect(() => {
    setPendingNote(readPendingCloseNote(show.id));
  }, [show.id]);

  // Back online with an unsent list: send it without anyone having to remember.
  const waitingNote = isShowClosedOut(show.status) && pendingNote !== null;
  useEffect(() => {
    if (waitingNote && online) void sendPendingNote();
  }, [waitingNote, online, sendPendingNote]);

  async function closeOutShow() {
    setIsClosing(true);
    setError(null);

    const childUpdates = [
      ...targets.trialIds.map(trialId =>
        replicatedTrialsTable.updateTrial(trialId, {
          status: 'completed',
          statusBeforeClose: trials.find(trial => trial.id === trialId)?.status ?? 'upcoming',
        })
      ),
      ...targets.classIds.map(classId =>
        replicatedClassesTable.updateClass(classId, {
          classStatus: 'completed',
          statusBeforeClose: classes.find(cls => cls.id === classId)?.status ?? 'upcoming',
        })
      ),
    ];

    const childResults = await Promise.allSettled(childUpdates);
    const failedChildCount = childResults.filter(result => result.status === 'rejected').length;

    if (failedChildCount > 0) {
      setIsClosing(false);
      setError('Closing the show did not finish. Try again after checking your connection.');
      toast.error('Closing the show did not finish. Please try again.');
      return;
    }

    try {
      await replicatedShowsTable.updateShow(targets.showId, {
        status: 'completed',
        closedAt: new Date().toISOString(),
      });
    } catch {
      setIsClosing(false);
      setError('Closing the show did not finish. Try again after checking your connection.');
      toast.error('Closing the show did not finish. Please try again.');
      return;
    }

    // The note of what was still open is online-only (staff-only table, not replicated). The
    // close itself is already queued and works offline, so a failed note is said plainly.
    // It runs after the close UI has finished, so a stalled request never holds the dialog.
    setIsClosing(false);
    setIsConfirmOpen(false);
    const openLines = [...readiness.openLines];
    queuePendingCloseNote(targets.showId, openLines);
    memoryNoteRef.current = openLines;
    setPendingNote(openLines);
    toast.success('Show closed.');
    void sendPendingNote().then(saved => {
      if (!saved) {
        toast.warning(
          'Closed on this device. The list of what was still open needs a connection, and will be sent when you are back online.'
        );
      }
    });
  }

  if (!showClosed && !canCloseShowStatus(show.status)) {
    return (
      <section className="rounded-md border bg-muted/30 p-4" aria-labelledby="close-out-show-title">
        <h3 id="close-out-show-title" className="text-base font-semibold">
          Close the show
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          A show can be closed once it is published.
        </p>
      </section>
    );
  }

  if (showClosed) {
    return (
      <section className="rounded-md border bg-muted/30 p-4" aria-labelledby="close-out-show-title">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 text-success" aria-hidden="true" />
          <div>
            <h3 id="close-out-show-title" className="text-base font-semibold">
              Show closed
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              This show is marked completed. Reports and submission history remain available here.
            </p>
            {pendingNote && (
              <div
                role="status"
                data-testid="close-note-pending"
                className="mt-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"
              >
                <p className="font-medium text-foreground">
                  {sendingNote
                    ? 'Sending what was still open...'
                    : 'Closed on this device, outstanding items still to send'}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {online
                    ? 'The list of what was still open has not reached myK9Show yet.'
                    : 'The list of what was still open needs a connection. It is kept on this device and sent when you are back online.'}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-2 min-h-11"
                  disabled={!online || sendingNote}
                  onClick={() => void sendPendingNote()}
                >
                  {sendingNote ? 'Sending...' : 'Send now'}
                </Button>
              </div>
            )}
            <ReopenShowAction showId={show.id} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-md border bg-card p-4" aria-labelledby="close-out-show-title">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 id="close-out-show-title" className="text-base font-semibold">
            Close the show
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Mark the show, trials, and open classes completed after reports and submissions are
            handled.
          </p>
        </div>

        <AlertDialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
          <AlertDialogTrigger asChild>
            <Button type="button" disabled={isClosing} className="w-full sm:w-auto">
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />
              {isClosing ? 'Closing...' : 'Close the show'}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
            <AlertDialogHeader>
              <AlertDialogTitle>Close the show?</AlertDialogTitle>
              <AlertDialogDescription>
                This marks the show completed and queues completion updates for open trials and
                classes. Reports and submission records will stay available.
              </AlertDialogDescription>
            </AlertDialogHeader>

            {!online && (
              <p role="status" className="rounded-md border p-3 text-sm text-muted-foreground">
                You are offline. The show will close on this device and finish closing when you
                reconnect. The list of what was still open needs a connection; it is kept here and
                sent when you are back online.
              </p>
            )}

            {readiness.hasConcerns && (
              <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <div className="flex items-start gap-2 font-medium text-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" aria-hidden="true" />
                  Review before closing
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                  {readiness.concernItems.map(concern => (
                    <ConcernItem
                      key={concern.text}
                      concern={concern}
                      showId={show.id}
                      deskLink={deskLink}
                      paymentDueLink={paymentDueLink}
                    />
                  ))}
                </ul>
              </div>
            )}

            <AlertDialogFooter>
              <AlertDialogCancel disabled={isClosing}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={closeOutShow} disabled={isClosing}>
                {readiness.hasConcerns ? 'Close anyway' : 'Close the show'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {readiness.hasConcerns ? (
        <div className="mt-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <div className="flex items-start gap-2 font-medium">
            <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" aria-hidden="true" />
            Review before closing the show
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {readiness.concernItems.map(concern => (
              <ConcernItem
                key={concern.text}
                concern={concern}
                showId={show.id}
                deskLink={deskLink}
                paymentDueLink={paymentDueLink}
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-4 inline-flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
          Nothing unresolved found in myK9 before closing the show.
        </p>
      )}

      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}
