import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Chip } from '@/components/base/Chip';
import { formatCurrency } from '@/lib/utils';
import { CLUB_REFUND_LABEL } from '@/features/financial/formMoney';
import { countRawEntryManagementPendingBucket } from '@/utils/entryCountSelectors';
import { describeEntryRemovals } from '@/features/payments/pullReconciliation';
import { getCheckInDeskHref } from '@/components/entries/management/checkInDesk/checkInDeskRoutes';
import { flaggedPullText } from '@/features/show-closeout/closeConcerns';
import {
  FLAGGED_PULLS_FAILED_TEXT,
  FLAGGED_PULLS_LOADING_TEXT,
} from '@/features/show-closeout/flaggedPulls';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import { FlaggedPullsOffDesk } from '@/features/show-closeout/FlaggedPullsOffDesk';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import {
  listShowIncidentCloseout,
  showIncidentCloseoutQueryKey,
} from '@/services/database/show-incidents';
import { listShowPayments, showPaymentsQueryKey } from '@/services/database/show-payments';
import {
  DESK_PAYMENT_METHODS,
  summarizeShowDayReconciliation,
  type DeskCollectionWindow,
  type ShowDayReconciliationEntry,
} from './showDayReconciliationSummary';
import { summarizeCloseoutStatus, type IncidentState } from './showCloseoutStatus';
import { formatIncidentType, summarizeShowIncidents } from './showIncidents';

interface ShowCloseoutSummaryProps {
  showId: string;
  entries: ShowDayReconciliationEntry[];
  /** When the show ran: payments and entries within it are counted (MYK9-677). */
  deskWindow: DeskCollectionWindow | null;
  /** The close step's one flag read, shared with the close action and the Finish list (MYK9-2180). */
  flaggedPulls: CloseoutFlaggedPulls;
  /** The close action's payment read (MYK9-2552), so the chip never says "Ready" beside it. */
  paymentDue?: PaymentDueRead | undefined;
  /** How many lines the close card lists as open, so the chip agrees with it (MYK9-1945). */
  openLineCount?: number | undefined;
  /**
   * Cash and check payments saved on this device and not confirmed (MYK9-2480). `null` = the
   * device could not be read; `undefined` = not read yet.
   */
  deskPaymentsOnDevice?: number | null | undefined;
}

const STAT_LABEL_CLASS = 'text-xs font-medium uppercase text-muted-foreground';
const STAT_VALUE_CLASS = 'text-xl font-semibold';

export function ShowCloseoutSummary({
  showId,
  entries,
  deskWindow,
  flaggedPulls,
  paymentDue,
  openLineCount,
  deskPaymentsOnDevice,
}: ShowCloseoutSummaryProps) {
  // Cash and check money is read from the payments ledger (MYK9-677), online
  // like the incident read below; see services/database/show-payments.ts.
  const paymentsQuery = useQuery({
    queryKey: showPaymentsQueryKey(showId),
    queryFn: () => listShowPayments(showId),
  });
  const recon = summarizeShowDayReconciliation(entries, deskWindow, paymentsQuery.data ?? []);
  const refundDecisionsUnknown = recon.refundDecisionUnknownCount > 0;
  const reconNeedsReview =
    recon.removalCount > 0 || recon.refundReviewCount > 0 || refundDecisionsUnknown;
  const removalBreakdown = describeEntryRemovals(recon.removals);
  const hasDeskMoney = DESK_PAYMENT_METHODS.some(
    method => recon.byMethod[method.id].count > 0 || recon.byMethod[method.id].amount !== 0
  );
  // Never a zero before the read completes: pending (including paused while
  // offline, which is not `isLoading`) shows a placeholder, a failure says so.
  const paymentsText = paymentsQuery.isSuccess
    ? formatCurrency(recon.paymentAmount)
    : paymentsQuery.isError
      ? 'Unavailable'
      : '…';
  const paymentCountText = paymentsQuery.isSuccess
    ? `${recon.paymentCount} ${recon.paymentCount === 1 ? 'payment' : 'payments'} during the show`
    : paymentsQuery.isError
      ? 'Unavailable'
      : 'Checking payments…';
  const refundReviewText =
    recon.refundReviewCount > 0
      ? `${formatCurrency(recon.refundReviewAmount)} paid entries`
      : recon.refundedCount > 0
        ? `${recon.refundedCount} already refunded`
        : 'No paid removals flagged';

  const incidentsQuery = useQuery({
    queryKey: showIncidentCloseoutQueryKey(showId),
    queryFn: () => listShowIncidentCloseout(showId),
  });
  const incidentSummary = summarizeShowIncidents(incidentsQuery.data ?? []);
  const incidentState: IncidentState = incidentsQuery.isLoading
    ? { state: 'loading' }
    : incidentsQuery.isError
      ? { state: 'error' }
      : { state: 'ready', reportableCount: incidentSummary.reportableCount };

  const status = summarizeCloseoutStatus({
    reconNeedsReview,
    removals: recon.removals,
    refundReviewCount: recon.refundReviewCount,
    waitingReviewCount: countRawEntryManagementPendingBucket(entries),
    flaggedPullDogCount:
      flaggedPulls.status === 'read'
        ? flaggedPulls.dogCount
        : flaggedPulls.status === 'failed'
          ? null
          : undefined,
    paymentDueFormCount:
      paymentDue?.status === 'read'
        ? paymentDue.formCount
        : paymentDue?.status === 'failed'
          ? null
          : undefined,
    openLineCount,
    deskPaymentsOnDevice,
    hasEntries: recon.totalEntryCount > 0,
    incidents: incidentState,
  });

  return (
    <section
      className="rounded-md border bg-card p-4"
      aria-labelledby="show-closeout-summary-title"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 id="show-closeout-summary-title" className="text-base font-semibold">
            Before you close the show
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Check the cash box against the payments below, settle pulls and removals, then clear
            reportable incidents before final filing.
          </p>
        </div>
        <Chip color={status.color} size="sm" className="w-fit">
          {status.label}
        </Chip>
      </div>

      {/* Attendance & fees — synchronous, prop-driven reconciliation. */}
      <div className="mt-5" role="group" aria-labelledby="show-closeout-attendance-title">
        <h4
          id="show-closeout-attendance-title"
          className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          Entries &amp; payments
        </h4>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div role="group" aria-label="Show entries">
            <p className={STAT_LABEL_CLASS}>Entries</p>
            <p className={STAT_VALUE_CLASS}>{recon.totalEntryCount}</p>
          </div>
          <div role="group" aria-label="Entries made during the show">
            <p className={STAT_LABEL_CLASS}>Entries made during the show</p>
            <p className={STAT_VALUE_CLASS}>{recon.entriesDuringShowCount}</p>
            <p className="text-xs text-muted-foreground">
              {recon.waivedDuringShowCount > 0
                ? `${recon.waivedDuringShowCount} waived`
                : 'Submitted on a show day'}
            </p>
          </div>
          <div role="group" aria-label="Payments received during the show">
            <p className={STAT_LABEL_CLASS}>Payments received</p>
            <p className={STAT_VALUE_CLASS}>{paymentsText}</p>
            {paymentsQuery.isError ? (
              <p className="text-xs text-destructive">
                {paymentCountText}: could not load payments. Reconnect and reopen this page.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">{paymentCountText}</p>
            )}
          </div>
          <div role="group" aria-label="Entries not running">
            <p className={STAT_LABEL_CLASS}>Not running</p>
            {/* MYK9-2752: every kind the line below lists, so the tile and its words agree. */}
            <p className={STAT_VALUE_CLASS}>{recon.removalCount}</p>
            {removalBreakdown && (
              <p className="text-xs text-muted-foreground">{removalBreakdown}</p>
            )}
          </div>
          <div role="group" aria-label="Manual refund review">
            <p className={STAT_LABEL_CLASS}>Refund review</p>
            {refundDecisionsUnknown ? (
              <>
                <p className={STAT_VALUE_CLASS}>Unknown</p>
                {/* MYK9-2099: a denied refund must never read as one still to decide. */}
                <p className="text-xs text-destructive">
                  Saved refund decisions could not be loaded. Reconnect and reopen this page.
                </p>
              </>
            ) : (
              <>
                <p className={STAT_VALUE_CLASS}>{recon.refundReviewCount}</p>
                <p className="text-xs text-muted-foreground">{refundReviewText}</p>
              </>
            )}
          </div>
        </div>

        {hasDeskMoney && paymentsQuery.isSuccess && (
          <div className="mt-3 flex flex-wrap gap-2">
            {DESK_PAYMENT_METHODS.map(method => ({
              ...method,
              value: recon.byMethod[method.id],
            }))
              .filter(method => method.value.count > 0 || method.value.amount !== 0)
              .map(method => (
                <span
                  key={method.id}
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium"
                >
                  <span>{method.label}</span>
                  <span>{method.value.count}</span>
                  <span>{formatCurrency(method.value.amount)}</span>
                </span>
              ))}
          </div>
        )}

        {/* MYK9-2145: a flag stays a flag until the secretary confirms it at the Check-in desk
            (docs/INTENT.md, Withdraw vs Pull), so it is not counted as a removal above. MYK9-2180:
            a read that did not succeed says so, never a count from older rows. */}
        {flaggedPulls.status === 'read' && flaggedPulls.dogCount > 0 && (
          <div className="mt-3">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span>{flaggedPullText(flaggedPulls.dogCount)}</span>
              {flaggedPulls.deskResolvable && (
                <Link
                  to={getCheckInDeskHref({ showId })}
                  className="inline-flex min-h-11 items-center gap-1 font-medium underline-offset-4 hover:underline"
                >
                  Open the Check-in desk
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </p>
            <FlaggedPullsOffDesk flags={flaggedPulls} />
          </div>
        )}
        {flaggedPulls.status === 'failed' && (
          <p className="mt-3 text-sm text-destructive">{FLAGGED_PULLS_FAILED_TEXT}</p>
        )}
        {flaggedPulls.status === 'loading' && (
          <p className="mt-3 text-sm text-muted-foreground">{FLAGGED_PULLS_LOADING_TEXT}</p>
        )}

        {recon.refundedCount > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {describeEntryRemovals(recon.refundedRemovals)}: {formatCurrency(recon.refundedAmount)}{' '}
            marked refunded.
          </p>
        )}

        {/* MYK9-2303: money the club paid back itself after the payout. Not a Stripe refund and
            not cash-box money, so it sits outside both figures above. */}
        {recon.clubRefundedAmount > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {CLUB_REFUND_LABEL}: {formatCurrency(recon.clubRefundedAmount)}
          </p>
        )}
      </div>

      {/* Incidents — async; owns its own loading/error/empty states. */}
      <div
        className="mt-5 border-t pt-4"
        role="group"
        aria-labelledby="show-closeout-incidents-title"
      >
        <h4
          id="show-closeout-incidents-title"
          className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          Incidents
        </h4>

        {incidentsQuery.isLoading ? (
          <p className="mt-3 text-sm text-muted-foreground">Checking the incident log...</p>
        ) : incidentsQuery.isError ? (
          <p className="mt-3 text-sm text-destructive">
            Could not load the incidents for this show. Open the incident log in Tools before filing
            reports.
          </p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div role="group" aria-label="All incidents">
                <p className={STAT_LABEL_CLASS}>All incidents</p>
                <p className={STAT_VALUE_CLASS}>{incidentSummary.totalCount}</p>
              </div>
              <div role="group" aria-label="Reportable incidents">
                <p className={STAT_LABEL_CLASS}>Reportable</p>
                <p className={STAT_VALUE_CLASS}>{incidentSummary.reportableCount}</p>
              </div>
              <div role="group" aria-label="Urgent incidents">
                <p className={STAT_LABEL_CLASS}>Urgent</p>
                <p className={STAT_VALUE_CLASS}>{incidentSummary.urgentCount}</p>
              </div>
            </div>

            {incidentSummary.latestReportable ? (
              <p className="mt-3 inline-flex items-start gap-2 text-sm text-muted-foreground">
                {incidentSummary.urgentCount > 0 ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" aria-hidden="true" />
                ) : (
                  <FileText className="mt-0.5 h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  Latest reportable:{' '}
                  {formatIncidentType(incidentSummary.latestReportable.incident_type)} -{' '}
                  {incidentSummary.latestReportable.summary}
                </span>
              </p>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No reportable incident follow-up is waiting in this show.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
