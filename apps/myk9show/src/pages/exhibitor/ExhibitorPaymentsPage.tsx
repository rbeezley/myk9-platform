/**
 * ExhibitorPaymentsPage — the logged-in exhibitor's own online payment history.
 *
 * Mostly read-only list of stripe_orders (RLS-scoped to the caller): date, show,
 * amount, status, and a per-row action, deep-linked by the order's show + entry
 * ids. For settled orders that action points at My Shows, where the printable
 * receipt uses an exact keyed order read for the charged amount and filters
 * the registration card to that order's entry rows.
 * For failed/cancelled orders it points at the cart-recovery / "Finish Payment"
 * flow (`/cart`) with the same scoping, so the exhibitor can retry without
 * hunting through My Shows. Complements MyEntriesPage's per-entry Receipt /
 * Finish Payment actions with a single chronological money view.
 *
 * The list is scoped by a single control — a calendar-year filter backed by
 * `?year=` — because the job this page is asked to do once a year is "what did
 * I spend last season". Nothing else on the exhibitor side answers that: My
 * Shows filters by entry lifecycle, the printable receipt is per-entry, and the
 * report registry has no exhibitor audience. Deliberately ONE control: no
 * search, no sort, no date range, no export. Filtering display rows means the
 * existing totals card re-totals the chosen year for free.
 *
 * The control itself is the shared list-toolkit's `ListViewTabs` (MYK9-815),
 * replacing the page-local `PaymentYearFilter` Select so every list in the app
 * reads the same way. It carries no per-year counts: each year's rows are
 * fetched from the server only once selected (`useMyPayments`), and counting
 * every year up front would mean fetching payment history the exhibitor never
 * asked to see — the same call the Entry Management rollout made for the
 * Waitlist view count (MYK9-795).
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ListViewTabs, type ListView } from '@/components/list-toolkit';
import { AmountDueSection } from './AmountDueSection';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useMyPaymentYears, useMyPayments } from '@/features/payments/useMyPayments';
import { useViewerId } from '@/hooks/useViewerId';
import { useMyEntryBalanceSummary } from '@/features/payments/useMyEntryBalanceSummary';
import {
  buildPaymentDisplayRows,
  formatPaymentCents,
  formatPaymentDate,
  paymentStatusLabel,
  type PaymentDisplayRow,
} from '@/features/payments/moneyPresentation';
import { PaymentActionContent, PaymentStatusBadge } from './PaymentHistoryCells';
import {
  ALL_PAYMENT_YEARS,
  canFilterPaymentYears,
  filterPaymentRowsByYear,
  isPaymentYearSelection,
  listPaymentYears,
  paymentYearQueryRange,
  type PaymentYearSelection,
} from '@/features/payments/paymentYearFilter';
import { PaymentsSummary } from './PaymentsSummaryCard';

/** A deleted or unlinked show has no name the exhibitor can read; the date and
 * receipt column carry the rest (MYK9-3870). */
const NO_SHOW_NAME = 'Show not available';

function PaymentRow({ row }: { row: PaymentDisplayRow }) {
  const showName = row.showName ?? NO_SHOW_NAME;
  const dateLabel = formatPaymentDate(row.date);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap tabular-nums">{dateLabel}</TableCell>
      <TableCell className="max-w-[16rem] truncate font-medium" title={showName}>
        {showName}
      </TableCell>
      {/* Wraps, never truncates: a refund's description is the only place
          that names the dog and class it was for, and a title tooltip never
          fires on touch. */}
      <TableCell className="whitespace-normal break-words">{row.description}</TableCell>
      <TableCell className="text-right tabular-nums whitespace-nowrap">
        {formatPaymentCents(row.amountCents, row.currency)}
      </TableCell>
      <TableCell>
        <PaymentStatusBadge status={row.status} />
      </TableCell>
      <TableCell>
        <PaymentActionContent row={row} />
      </TableCell>
    </TableRow>
  );
}

/**
 * Phone-width row for a single payment. The desktop table hides
 * amount/status/receipt past the viewport edge on a 390px phone (MYK9-71
 * elderly/novice audit finding), so the same facts are reshaped here, not
 * duplicated.
 *
 * Compact on purpose (MYK9-2992): show and amount share the first line, with
 * the amount right-aligned so a column of amounts scans like a statement;
 * date, description and status share the second; the receipt action sits
 * below with its 44px target. The previous labeled card spent a tall block on
 * each payment and pushed the first receipt off a 375 x 812 screen. The
 * Amount / Status / Receipt labels are still there for assistive tech as
 * screen-reader-only dt elements, so each value keeps its name.
 */
function PaymentCard({ row }: { row: PaymentDisplayRow }) {
  const showName = row.showName ?? NO_SHOW_NAME;
  const dateLabel = formatPaymentDate(row.date);
  const amountLabel = formatPaymentCents(row.amountCents, row.currency);
  // The divider is a full-strength border, not border/60: at 60% it measured
  // 1.20:1 in light and 1.11:1 in dark. No zebra tint: --muted and --card are
  // both #1e1c19 in dark, so a stripe would be dead in one theme.
  return (
    <div
      role="group"
      aria-label={`Payment for ${showName} on ${dateLabel}`}
      className="border-b border-border px-4 pt-3 pb-1 last:border-b-0"
    >
      <div className="flex items-start justify-between gap-3">
        {/* line-clamp, not truncate: the full name was reachable only through
            the title attribute, which never fires on touch. */}
        <p className="line-clamp-2 min-w-0 text-base font-medium">{showName}</p>
        <dl className="shrink-0 text-right">
          <dt className="sr-only">Amount</dt>
          <dd
            className="whitespace-nowrap text-base font-semibold tabular-nums"
            aria-label={`Amount: ${amountLabel}`}
          >
            {amountLabel}
          </dd>
        </dl>
      </div>
      <div className="mt-0.5 flex items-start justify-between gap-3 text-sm text-muted-foreground">
        <p className="whitespace-nowrap tabular-nums">{dateLabel}</p>
        <dl className="shrink-0">
          <dt className="sr-only">Status</dt>
          <dd aria-label={`Status: ${paymentStatusLabel(row.status)}`}>
            <PaymentStatusBadge status={row.status} />
          </dd>
        </dl>
      </div>
      {/* Full width and unclamped: a refund row's description names the dog
          and class, and two refunds for the same show differ only here. */}
      <p className="mt-0.5 break-words text-sm text-muted-foreground">{row.description}</p>
      <dl>
        <dt className="sr-only">Receipt</dt>
        <dd>
          <PaymentActionContent row={row} />
        </dd>
      </dl>
    </div>
  );
}

/** Below this measured container width the desktop table's Description
 * column no longer has room beside Date/Show/Amount/Status/Receipt (at 640px
 * it was left about 3px), so the rows are reshaped into stacked phone rows
 * instead. At 800px the fixed columns leave Description about 150px. */
const MOBILE_BREAKPOINT = 800;

/**
 * Payment history, container-width aware. Desktop keeps the existing table;
 * a measured-narrow container (phones) reshapes the same rows into labeled
 * cards so amount/status/receipt stay discoverable without a horizontal
 * scroll or hidden columns. `PaymentRow` and `PaymentCard` share the same
 * action logic (`PaymentActionContent`) so nothing is duplicated, only
 * relaid out.
 */
function PaymentsHistoryList({ rows }: { rows: PaymentDisplayRow[] }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const isNarrow = width !== null && width < MOBILE_BREAKPOINT;

  return (
    <Card>
      <CardContent ref={ref} className="p-0">
        {isNarrow ? (
          <div>
            {rows.map(row => (
              <PaymentCard key={row.id} row={row} />
            ))}
          </div>
        ) : (
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-32">Date</TableHead>
                <TableHead className="w-[22%]">Show</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="w-28 text-right">Amount</TableHead>
                <TableHead className="w-28">Status</TableHead>
                <TableHead className="w-32">Receipt</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(row => (
                <PaymentRow key={row.id} row={row} />
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default function ExhibitorPaymentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const yearParam = searchParams.get('year');
  const queryYear = paymentYearQueryRange(yearParam) ? yearParam! : ALL_PAYMENT_YEARS;
  const needsPaymentYearMetadata = queryYear !== ALL_PAYMENT_YEARS;
  // Scopes both ledger caches to the signed-in account (MYK9-429).
  const viewerId = useViewerId();
  const {
    data: payments,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useMyPayments(queryYear, viewerId);
  const {
    data: knownPaymentYears,
    isError: isPaymentYearsError,
    isFetching: isPaymentYearsFetching,
    refetch: refetchPaymentYears,
  } = useMyPaymentYears(needsPaymentYearMetadata, viewerId);
  const {
    data: balanceSummary,
    isLoading: isBalanceLoading,
    isError: isBalanceError,
  } = useMyEntryBalanceSummary();
  // Stable identity for PaymentsSummary's own memo, and one less array
  // allocation on every background render: AuthContext refetches the user
  // profile on a 60s interval, so this page re-renders on its own.
  const paymentRows = useMemo(
    () => (payments ? buildPaymentDisplayRows(payments) : []),
    [payments]
  );

  // The selected year lives in the URL, not local state — same convention as
  // My Shows' `?tab=`, so the view survives refresh, back/forward, and a link
  // an exhibitor mails to their accountant. Derived straight from the params
  // rather than synced into state (no set-state-in-effect).
  const paymentYears = useMemo(
    () => knownPaymentYears ?? listPaymentYears(paymentRows),
    [knownPaymentYears, paymentRows]
  );
  // Defaults to all time, and an unrecognized `?year=` falls back to it. A
  // money surface must not open having silently hidden rows, and an empty
  // ledger from a stale link reads as "you paid nothing" rather than "that
  // year has no payments".
  const selectedYear: PaymentYearSelection = isPaymentYearSelection(yearParam, paymentYears)
    ? yearParam
    : ALL_PAYMENT_YEARS;

  const setSelectedYear = useCallback(
    (year: PaymentYearSelection) => {
      setSearchParams(
        previous => {
          const next = new URLSearchParams(previous);
          // 'all' is the default; keep it out of the canonical URL.
          if (year === ALL_PAYMENT_YEARS) next.delete('year');
          else next.set('year', year);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const canFilterByYear = useMemo(
    () => canFilterPaymentYears(paymentRows) || selectedYear !== ALL_PAYMENT_YEARS,
    [paymentRows, selectedYear]
  );

  // Views for the shared list-toolkit's ListViewTabs (MYK9-815). No `count`:
  // see the module doc for why a per-year count would need fetching years
  // the exhibitor never selected.
  const yearViews = useMemo<ListView[]>(
    () => [
      { id: ALL_PAYMENT_YEARS, label: 'All time' },
      ...paymentYears.map(year => ({ id: year, label: year })),
    ],
    [paymentYears]
  );

  const visibleRows = useMemo(
    () => filterPaymentRowsByYear(paymentRows, selectedYear),
    [paymentRows, selectedYear]
  );

  return (
    <div className="container mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My Payments</h1>
        <p className="text-muted-foreground">What you owe and what you&apos;ve paid online.</p>
      </div>

      <AmountDueSection
        summary={balanceSummary}
        isLoading={isBalanceLoading}
        isError={isBalanceError}
      />

      {/* MYK9-3179 (C21): one titled history area under the amount due, in every state, so what
          is owed and what was paid read as two separate things. */}
      <section aria-labelledby="payment-history-heading" className="space-y-3">
        {/* The filter sits with the heading it scopes, below the Amount due card, so it reads
            as covering the history and not the balances above it. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="payment-history-heading" className="text-base font-semibold">
            Payment history
          </h2>
          {!isLoading &&
          !isError &&
          !isPaymentYearsError &&
          payments &&
          payments.length > 0 &&
          canFilterByYear ? (
            <ListViewTabs
              views={yearViews}
              activeId={selectedYear}
              onSelect={year => setSelectedYear(year)}
              label="Filter payment history by year"
              compact
            />
          ) : null}
        </div>
        {isLoading ? (
          <Card>
            <CardContent
              role="status"
              aria-label="Loading your payment history"
              className="space-y-3 py-6"
            >
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-5/6" />
              <Skeleton className="h-6 w-4/6" />
              <Skeleton className="h-6 w-5/6" />
            </CardContent>
          </Card>
        ) : isError || isPaymentYearsError ? (
          <Card>
            {/* Cause-agnostic on purpose. The payment queries throw on any
                failure, connectivity included but also permissions and 5xx, so
                naming a cause here would be a guess — and promising it will
                come back on its own is a guess that never resolves. Say what
                happened, offer the retry, keep it calm (PRODUCT.md: poor
                connectivity must not read as user failure). */}
            <CardContent role="alert" className="space-y-3 py-12 text-center text-muted-foreground">
              <p>We couldn&apos;t load your payment history just now.</p>
              <Button
                variant="outline"
                size="touch"
                onClick={() => {
                  void refetch();
                  if (needsPaymentYearMetadata) void refetchPaymentYears();
                }}
                disabled={isFetching || isPaymentYearsFetching}
              >
                {isFetching || isPaymentYearsFetching ? 'Trying again...' : 'Try again'}
              </Button>
            </CardContent>
          </Card>
        ) : !payments || payments.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              No payments yet. When you pay for entries online, they&apos;ll appear here.
            </CardContent>
          </Card>
        ) : (
          <>
            <PaymentsSummary
              rows={visibleRows}
              yearLabel={selectedYear === ALL_PAYMENT_YEARS ? null : selectedYear}
            />
            <PaymentsHistoryList rows={visibleRows} />
          </>
        )}
      </section>
    </div>
  );
}
