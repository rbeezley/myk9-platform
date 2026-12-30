/**
 * The payout ledger's summary, error card and by-show table, moved out of
 * PayoutLedgerPage.tsx unchanged (MYK9-2538) so the page stays under 500 lines.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  resolveUnsettledState,
  summarizeLedger,
  type LedgerRow,
} from '@/features/payments/payoutLedger';
import {
  resolvePayoutLedgerEmptyState,
  type OverviewChargeActivity,
} from './payoutLedgerEmptyState';
import { getPayoutStatusPresentation } from './adminStatusPresentation';
import { formatCents, formatDeductionCents } from '@/lib/format/cents';

export function LedgerSummary({ rows }: { rows: LedgerRow[] }) {
  const {
    outstandingCents,
    paidOutCents,
    unavailableShowCount,
    uncollectedRefundCount,
    uncollectedRefundCents,
  } = summarizeLedger(rows);
  return (
    <dl className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2">
      <div className="border-b border-border p-5 sm:border-b-0 sm:border-r">
        {/* The page's one liability figure. A second, narrower one used to sit
            in the income card above — pending + processing + failed transfers,
            i.e. only shows that already HAVE a payout record. Two "owed"
            numbers that legitimately disagreed, ~200px apart, with nothing
            saying why. The subset was deleted rather than relabelled: this
            figure answers the page's actual question and recomputes a failed
            payout's stale amount instead of trusting it. One thing did go: the
            deleted panel showed a failed-transfer DOLLAR total, where
            Reconciliation attention only shows a count. The money is still in
            the figure below and on each failed show's own row, so nothing is
            hidden — but "counted" is not "broken out", and this comment should
            not pretend otherwise. */}
        <dt className="text-sm text-muted-foreground">Owed to clubs</dt>
        <dd className="mt-1 text-xl font-semibold tabular-nums text-primary">
          {formatCents(outstandingCents)}
        </dd>
        <dd className="mt-2 text-sm text-muted-foreground">
          Online fees collected but not yet paid out, across every show, including shows with no
          payout record yet.
        </dd>
      </div>
      <div className="p-5">
        <dt className="text-sm text-muted-foreground">Paid out to date</dt>
        <dd className="mt-1 text-xl font-semibold tabular-nums">{formatCents(paidOutCents)}</dd>
        <dd className="mt-2 text-sm text-muted-foreground">Completed Stripe transfers.</dd>
      </div>
      {unavailableShowCount > 0 && (
        /* The cents ARE in the totals above; what is missing is the identity of
           the show they belong to. Say exactly that — an operator who sees an
           unnamed row must know the figure is complete, not that money is lost. */
        <div className="border-t border-border p-4 sm:col-span-2">
          <p className="text-sm text-muted-foreground">
            {unavailableShowCount === 1
              ? '1 show below could not be identified. Its money is included in the totals above.'
              : `${unavailableShowCount} shows below could not be identified. Their money is included in the totals above.`}
          </p>
        </div>
      )}
      {uncollectedRefundCount > 0 && (
        <div className="border-t border-border p-4 sm:col-span-2">
          <p className="text-sm text-muted-foreground">
            {uncollectedRefundCount} {uncollectedRefundCount === 1 ? 'refund' : 'refunds'} totaling{' '}
            {formatCents(uncollectedRefundCents)} {uncollectedRefundCount === 1 ? 'is' : 'are'}{' '}
            recorded against {uncollectedRefundCount === 1 ? 'an entry' : 'entries'} not marked as
            paid. These amounts are excluded from Collected, Refunds, and Net owed until reconciled.
          </p>
        </div>
      )}
    </dl>
  );
}

export function LedgerError({ onRetry }: { onRetry: () => void }) {
  return (
    <Card role="alert">
      <CardContent className="py-10 text-center">
        <p className="font-medium">Could not load the payout ledger.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Amounts are unavailable right now, not zero.
        </p>
        {/* NOT variant="outline": buttonVariants gives outline
            `bg-card text-card-foreground`, so the control measures 1.00:1
            against the card it sits on — invisible, on
            the one affordance that only appears when the money failed to load.
            The default filled variant clears 3:1 in both themes. */}
        <Button className="mt-4 min-h-11" onClick={onRetry}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}

/* Warning tone for a payout past its settle date. Uses the shared admin status
   classes rather than a one-off so it stays consistent with the other badges,
   and because `border-warning/*` / `bg-warning/*` DO compile — those tokens
   carry <alpha-value>, unlike the plain var() tokens (see index.css:265). */
const OVERDUE_STATUS_CLASS = 'border-warning/30 bg-warning/10 text-warning hover:bg-warning/10';

/**
 * What to call a show whose record we could not read (MYK9-233).
 *
 * Deliberately names the gap instead of falling back to "Unknown show": the
 * operator needs to know the row is a READ FAILURE they can act on, not a show
 * that happens to be missing a name. The id is shown because it is the only
 * handle they have for chasing it.
 */
export function showLabel(row: LedgerRow): string {
  return row.showName ?? `Show unavailable (${row.showId.slice(0, 8)})`;
}

/**
 * What the settle-date cell should read.
 *
 * Kept next to `statusBadge` because the two describe the same fact and used to
 * disagree: for an unreadable show the cell said "Not scheduled" (a claim about
 * the show's data) while the badge said the record could not be read.
 */
function settleDateLabel(row: LedgerRow): string {
  if (row.settleDate) return row.settleDate;
  return row.showUnavailable ? 'Unknown' : 'Not scheduled';
}

/**
 * A show with no payout row is not one situation but three, and the single
 * "Not settled" badge hid the only one that needs the operator: money whose
 * settle date has passed with no transfer ever created. That is a cron that did
 * not run, and it looked exactly like a show settling next month.
 */
function statusBadge(row: LedgerRow, today: string) {
  if (row.payoutStatus) {
    const presentation = getPayoutStatusPresentation(row.payoutStatus);
    return <Badge className={presentation.className}>{presentation.label}</Badge>;
  }
  switch (resolveUnsettledState(row.settleDate, today, row.netOwedCents, row.showUnavailable)) {
    case 'unknown':
      return (
        <Badge variant="outline">
          Settle date unknown
          <span className="sr-only">, this show&apos;s record could not be read</span>
        </Badge>
      );
    case 'nothing-owed':
      return <Badge variant="outline">Nothing owed</Badge>;
    case 'overdue':
      return (
        <Badge className={OVERDUE_STATUS_CLASS}>
          Past due
          <span className="sr-only">, settle date passed with no transfer created</span>
        </Badge>
      );
    case 'scheduled':
      return <Badge variant="outline">Scheduled</Badge>;
    default:
      return (
        <Badge variant="outline">
          Not scheduled
          <span className="sr-only">, the show has no end date</span>
        </Badge>
      );
  }
}

const LEDGER_COLUMNS = [
  ['club', 'Club'],
  ['show', 'Show'],
  ['collected', 'Online collected'],
  ['refunds', 'Refunds'],
  ['net-owed', 'Net owed'],
  ['settle-date', 'Settle date'],
  ['status', 'Status'],
] as const;

/* MYK9-3753: the row stacks until the ledger card itself is wide enough for all
   seven columns (their minimum widths add up to 56rem). A viewport breakpoint
   cannot tell, because the sidebar takes part of a tablet's width. */
const LEDGER_GRID_COLUMNS =
  '[@container(min-width:56rem)]:grid-cols-[minmax(8rem,1.2fr)_minmax(10rem,1.5fr)_minmax(7rem,1fr)_minmax(5rem,.8fr)_minmax(7rem,1fr)_minmax(8rem,1fr)_minmax(11rem,1.5fr)]';

function ledgerValueId(showId: string, column: string): string {
  return `payout-${showId}-${column}`;
}

function LedgerCell({
  showId,
  column,
  className,
  children,
}: {
  showId: string;
  column: (typeof LEDGER_COLUMNS)[number][0];
  className?: string;
  children: ReactNode;
}) {
  const label = LEDGER_COLUMNS.find(([key]) => key === column)?.[1] ?? column;
  const valueId = ledgerValueId(showId, column);
  return (
    <div
      role="cell"
      aria-labelledby={`payout-column-${column} ${valueId}`}
      className={`min-w-0 p-3 [@container(min-width:56rem)]:px-2 [@container(min-width:56rem)]:py-3 ${className ?? ''}`}
    >
      <span
        aria-hidden="true"
        className="mb-1 block text-sm text-muted-foreground [@container(min-width:56rem)]:hidden"
      >
        {label}
      </span>
      <span id={valueId}>{children}</span>
    </div>
  );
}

/** One responsive row; the same node is a mobile card and a desktop row. */
function PayoutLedgerRow({ row, today }: { row: LedgerRow; today: string }) {
  return (
    <div
      role="row"
      data-testid="payout-ledger-row"
      className={`grid gap-x-3 rounded-xl border bg-card shadow-sm ${LEDGER_GRID_COLUMNS} [@container(min-width:56rem)]:items-center [@container(min-width:56rem)]:gap-0 [@container(min-width:56rem)]:rounded-none [@container(min-width:56rem)]:border-0 [@container(min-width:56rem)]:border-b [@container(min-width:56rem)]:bg-transparent [@container(min-width:56rem)]:shadow-none`}
    >
      <LedgerCell showId={row.showId} column="club" className="font-medium text-foreground">
        {row.clubName ?? <span className="text-muted-foreground">Unknown club</span>}
      </LedgerCell>
      <LedgerCell
        showId={row.showId}
        column="show"
        className="font-medium text-foreground break-words"
      >
        {/* A show we could not read keeps plain text: its page would open empty. */}
        {row.showUnavailable ? (
          showLabel(row)
        ) : (
          <Link
            className="text-primary underline underline-offset-4"
            to={`/shows/${encodeURIComponent(row.showId)}`}
          >
            {showLabel(row)}
          </Link>
        )}
      </LedgerCell>
      <LedgerCell
        showId={row.showId}
        column="collected"
        className="tabular-nums [@container(min-width:56rem)]:text-right"
      >
        {formatCents(row.onlineCollectedCents)}
      </LedgerCell>
      <LedgerCell
        showId={row.showId}
        column="refunds"
        className="tabular-nums text-muted-foreground [@container(min-width:56rem)]:text-right"
      >
        {formatDeductionCents(row.refundedCents)}
      </LedgerCell>
      <LedgerCell
        showId={row.showId}
        column="net-owed"
        className="font-medium tabular-nums [@container(min-width:56rem)]:text-right"
      >
        {formatCents(row.netOwedCents)}
        {row.netOwedSource === 'transfer' && (
          <span className="block text-xs font-normal text-muted-foreground">
            {row.payoutStatus === 'completed' ? 'as transferred' : 'as recorded'}
          </span>
        )}
      </LedgerCell>
      <LedgerCell
        showId={row.showId}
        column="settle-date"
        className="tabular-nums whitespace-nowrap"
      >
        {row.settleDate ?? <span className="text-muted-foreground">{settleDateLabel(row)}</span>}
      </LedgerCell>
      <LedgerCell showId={row.showId} column="status" className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {statusBadge(row, today)}
          {row.stripeTransferId && (
            <span
              className="inline-block max-w-[10rem] truncate font-mono text-xs text-muted-foreground"
              title={`Stripe transfer ${row.stripeTransferId}`}
            >
              {row.stripeTransferId}
            </span>
          )}
        </div>
      </LedgerCell>
    </div>
  );
}

export function LedgerTable({
  rows,
  today,
  overviewCharges,
}: {
  rows: LedgerRow[];
  today: string;
  /* MYK9-395: the overview's charge-derived total is a DIFFERENT source from
     these rows, so an empty ledger is only evidence about the ledger. The state
     is threaded in explicitly (never re-derived here) purely to decide which
     empty sentence is defensible — no amount on this page comes from it. */
  overviewCharges: OverviewChargeActivity;
}) {
  const emptyState = resolvePayoutLedgerEmptyState({
    rowCount: rows.length,
    overviewCharges,
  });
  if (emptyState) {
    return (
      <Card>
        <CardContent className="space-y-2 py-10 text-center text-muted-foreground">
          <p className="text-foreground">{emptyState.headline}</p>
          <p className="mx-auto max-w-prose text-sm">{emptyState.detail}</p>
          {emptyState.guidance && (
            <p className="mx-auto max-w-prose text-sm">{emptyState.guidance}</p>
          )}
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent
        className="overflow-x-auto p-0 [container-type:inline-size]"
        role="region"
        aria-label="Payout ledger"
        tabIndex={0}
      >
        <div
          role="table"
          aria-label="Payout ledger by show"
          data-testid="payout-ledger-table"
          className="w-full min-w-0 text-sm"
        >
          <div role="rowgroup" className="border-b border-border">
            <div
              role="row"
              className={`grid ${LEDGER_GRID_COLUMNS} sr-only [@container(min-width:56rem)]:not-sr-only`}
            >
              {LEDGER_COLUMNS.map(([column, label]) => (
                <div
                  key={column}
                  role="columnheader"
                  id={`payout-column-${column}`}
                  className="p-3 text-left font-medium text-muted-foreground [@container(min-width:56rem)]:px-2 [@container(min-width:56rem)]:py-3"
                >
                  {label}
                </div>
              ))}
            </div>
          </div>
          <div
            role="rowgroup"
            className="space-y-3 p-3 [@container(min-width:56rem)]:space-y-0 [@container(min-width:56rem)]:p-0"
          >
            {rows.map(row => (
              <PayoutLedgerRow key={row.showId} row={row} today={today} />
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
