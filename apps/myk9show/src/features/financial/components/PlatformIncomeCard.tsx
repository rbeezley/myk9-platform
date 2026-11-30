// Platform income + attention section for /admin/payouts (unified-financial-
// dashboard, MYK9-54, task 4.1). Presents THREE figures SEPARATELY, each with a
// source/formula label, so gross fee income, net income, and outstanding transfer
// liability are never confused (design.md decision 2 + risk "users confuse gross
// fees with net income"). Calm oversight per docs/INTENT.md's site-admin feeling:
// normal pending/self-healing states never render red — see platformAttention.ts.
import { AlertTriangle, ChevronDown, CircleAlert, ShieldCheck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import type { PlatformIncomeSummary } from '@/features/financial';
import type { PlatformAttentionSummary } from './platformAttention';
import { usePlatformFinancialOverview } from './usePlatformFinancialOverview';
import {
  alertsReadState,
  deriveTiesOut,
  openRefundIdsOf,
  uncheckedSentence,
  type TiesOutVerdict,
} from './platformTiesOut';
import { formatCents } from '@/lib/format/cents';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';
import { useOperatorAlerts } from '@/features/admin-system-health/useOperatorAlerts';
import { refundQueueState } from '@/features/admin-system-health/refundRequestNames';

interface FigureProps {
  label: string;
  value: string;
  formula: string;
}

function Figure({ label, value, formula }: FigureProps) {
  return (
    <div className="min-w-0 border-b border-border p-5 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">{value}</dd>
      <dd>
        <details className="group mt-3 text-xs text-muted-foreground">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-medium text-[color-mix(in_srgb,var(--foreground)_80%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            How this is calculated
            <ChevronDown
              aria-hidden
              className="size-3.5 transition-transform group-open:rotate-180"
            />
          </summary>
          <p className="pb-1 leading-relaxed">{formula}</p>
        </details>
      </dd>
    </div>
  );
}

function PlatformFigures({ income }: { income: PlatformIncomeSummary }) {
  const { availableCents, pendingResidualCents, pendingOrderCount } = income.netPlatformIncome;
  const { orderCount, grossCents, refundedCents, makeWholeRefundedCents, netCents } =
    income.nonEntry;
  const refundedTotal = refundedCents + makeWholeRefundedCents;

  // The net figure is ALWAYS a real number now. It used to read "Pending" the
  // moment a single order's Stripe balance transaction was delayed, which would
  // have held the headline number hostage to one slow fee. The nightly fee job
  // (cron-stripe-fee-backfill, MYK9-2541) fills a missing fee in for orders up to
  // 30 days old, and the order then drops out of this count. Until then the
  // orders whose processing cost is still unknown are named in the note below
  // instead of silently disappearing into a zero.
  const pendingNote =
    pendingOrderCount > 0
      ? ` Excludes ${pendingOrderCount} order${pendingOrderCount === 1 ? '' : 's'} ` +
        `whose Stripe processing fee is not captured yet ` +
        `(up to ${formatCents(pendingResidualCents)} of fee income still to net out).`
      : '';

  return (
    <Card role="group" aria-label="Platform income overview" className="overflow-hidden">
      <dl
        className={`grid grid-cols-1 sm:grid-cols-2 ${orderCount > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}
      >
        <Figure
          label="Online collected"
          value={formatCents(income.onlineCollectedCents)}
          formula="Gross charged − post-hoc refunds − cart-overflow make-whole refunds"
        />
        <Figure
          label="Gross platform-fee income"
          value={formatCents(income.grossPlatformFeeCents)}
          formula="Sum of the platform-fee snapshot on each online order"
        />
        {/* Cart-overflow make-whole refunds are excluded from the net formula on
            purpose: the platform earned no fee and made no transfer on those
            lines, so returning that money is not a loss. So are club-funded
            refunds (MYK9-997): a show-cancellation or secretary refund is docked
            from the club's payout. Only the refunds the platform funded are a
            loss, and each kind arrives as its own explicit column. */}
        <Figure
          label={pendingOrderCount > 0 ? 'Net platform income so far' : 'Net platform income'}
          value={formatCents(availableCents)}
          formula={
            'Fee income − captured Stripe processing fees − refunds the platform funded, ' +
            'over the orders whose processing fee is captured. Show-cancellation and ' +
            "secretary refunds come out of the club's payout and are not subtracted." +
            pendingNote
          }
        />
        {orderCount > 0 && (
          <Figure
            label="One-time payments (net)"
            value={formatCents(netCents)}
            formula={
              `${orderCount} non-entry charge${orderCount === 1 ? '' : 's'} totalling ` +
              `${formatCents(grossCents)} gross, less ${formatCents(refundedTotal)} refunded. ` +
              'Reported separately and never counted as entry collections or fee income.'
            }
          />
        )}
      </dl>
    </Card>
  );
}

const LAST_READ_NOTE = 'These reconciliation figures are from the last successful read.';

function TruncationNote() {
  return (
    <p className="text-xs text-muted-foreground">
      Showing a partial scan: more reconciliation rows exist than this view walked, so these counts
      are a minimum.
    </p>
  );
}

/** What else is open (beside the attention badges) and what could not be read. */
function TiesOutLines({
  verdict,
  includeUnchecked = true,
}: {
  verdict: TiesOutVerdict;
  includeUnchecked?: boolean;
}) {
  if (verdict.kind === 'all-clear') return null;
  const lines = verdict.open.filter(line => line.source !== 'reconciliation');
  const unchecked = includeUnchecked ? uncheckedSentence(verdict.unchecked) : null;
  if (lines.length === 0 && !unchecked) return null;
  return (
    <ul className="space-y-1 text-sm" data-testid="ties-out-lines">
      {lines.map(line => (
        <li key={line.source} className="text-foreground">
          {line.text}
        </li>
      ))}
      {unchecked ? <li className="text-muted-foreground">{unchecked}</li> : null}
    </ul>
  );
}

function AttentionSection({
  attention,
  detailTruncated,
  verdict,
  figuresRead,
}: {
  attention: PlatformAttentionSummary;
  detailTruncated: boolean;
  verdict: TiesOutVerdict;
  /** False when the attention figures are cached rows shown while offline or paused. */
  figuresRead: boolean;
}) {
  if (attention.totalCount === 0) {
    // "Everything ties out" is a claim about money, so it shows only
    // when every source behind it was read and is empty (MYK9-2538 PR 3).
    if (verdict.kind === 'all-clear') {
      return (
        <Card>
          <CardContent className="py-6 flex items-center gap-3 text-muted-foreground">
            <ShieldCheck className="h-5 w-5 text-success" />
            <div>
              <p className="text-sm">No reconciliation attention items. Everything ties out.</p>
              {detailTruncated ? <TruncationNote /> : null}
            </div>
          </CardContent>
        </Card>
      );
    }
    return (
      <Card>
        <CardContent className="py-6 flex items-start gap-3">
          <CircleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="space-y-2">
            {!figuresRead ? (
              <p className="text-sm text-muted-foreground">{LAST_READ_NOTE}</p>
            ) : !detailTruncated ? (
              <p className="text-sm text-muted-foreground">No reconciliation attention items.</p>
            ) : null}
            <TiesOutLines verdict={verdict} />
            {detailTruncated ? <TruncationNote /> : null}
          </div>
        </CardContent>
      </Card>
    );
  }

  const items: Array<{ key: string; label: string; count: number }> = [
    { key: 'failed', label: 'Failed transfers', count: attention.failedTransferCount },
    {
      key: 'fee',
      label: 'Missing platform-fee snapshots',
      count: attention.missingPlatformFeeSnapshotCount,
    },
  ].filter(item => item.count > 0);

  return (
    <Card className="border-destructive/40">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <AlertTriangle className="h-4 w-4 text-destructive" />
          Reconciliation attention
        </CardTitle>
        <CardDescription>
          Recorded facts only. A normal pending or self-healing payout never appears here, and no
          item here is inferred from the numbers.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {items.map(item => (
            <Badge key={item.key} variant="destructive">
              {item.label}: {item.count}
            </Badge>
          ))}
        </div>
        {!figuresRead ? <p className="text-sm text-muted-foreground">{LAST_READ_NOTE}</p> : null}
        <TiesOutLines verdict={verdict} />
        {detailTruncated ? <TruncationNote /> : null}
      </CardContent>
    </Card>
  );
}

function PlatformIncomeError({ onRetry }: { onRetry: () => void }) {
  return (
    <Card role="alert">
      <CardContent className="py-10 text-center">
        <p className="font-medium">Could not load platform financial reconciliation.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Figures are unavailable right now, not zero. The payout ledger below loads separately.
        </p>
        {/* Not variant="outline" — bg-secondary === --card in dark, so the
            control measures 1.00:1 against this card. See PayoutLedgerPage. */}
        <Button className="mt-4 min-h-11" onClick={onRetry}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}

export function PlatformIncomeCard() {
  const { data, isLoading, isError, fetchStatus, refetch } = usePlatformFinancialOverview();
  // Site-admin reads. This card renders only on /admin/payouts; the refund
  // queue shares the "Waiting for you" block's query key, so no second fetch.
  const online = useOnlineStatus();
  const refundQuery = useRefundRequests();
  const alertsQuery = useOperatorAlerts();

  // Computed before the loading and error returns: the refund queue and the
  // alerts are read independently, so a failed or slow reconciliation read must
  // not hide what they already know.
  const figuresRead = !!data && !isError && fetchStatus !== 'paused' && online;
  const refundQueue = refundQueueState(refundQuery, online);
  const verdict = deriveTiesOut({
    reconciliation:
      figuresRead && data
        ? {
            attentionCount: data.attention.totalCount,
            missingFeeOrderCount: data.summary.platformIncome.netPlatformIncome.pendingOrderCount,
            complete: !data.detailTruncated,
          }
        : null,
    refundQueue,
    alerts: alertsReadState(alertsQuery, online),
    openRefundIds: openRefundIdsOf(refundQueue, refundQuery.dataUpdatedAt),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="space-y-4" role="status" aria-label="Loading platform income">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
        <TiesOutLines verdict={verdict} includeUnchecked={false} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-4">
        <PlatformIncomeError onRetry={() => void refetch()} />
        <TiesOutLines verdict={verdict} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PlatformFigures income={data.summary.platformIncome} />
      <AttentionSection
        attention={data.attention}
        detailTruncated={data.detailTruncated}
        verdict={verdict}
        figuresRead={figuresRead}
      />
    </div>
  );
}
