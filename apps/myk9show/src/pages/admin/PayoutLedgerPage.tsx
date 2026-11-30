/**
 * PayoutLedgerPage — site-admin payout ledger + platform fee setting.
 *
 * Two financial responsibilities on one page (per the 2026-06-10 decision):
 *  - Platform fee: the one place to change the platform_settings fee columns
 *    (percent + flat per-checkout component + floor) with no deploy, read by
 *    stripe-checkout / stripe-payment-link and mirrored by the cart preview.
 *  - Payout ledger: cross-club liabilities — "whose money is in the platform's
 *    Stripe balance right now?" The operator-only complement to ClubPaymentsCard.
 *
 * Behind the SITE_ADMIN route guard; writes are also RLS + trigger gated.
 */

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Wallet, Percent, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { usePlatformFeeRatesQuery } from '@/hooks/queries/usePlatformFeeRates';
import { formatPlatformFeeLabel, type PlatformFeeRates } from '@/store/cartStore.helpers';
import { useUpdatePlatformFee } from '@/features/payments/useUpdatePlatformFee';
import { usePlatformPayoutLedger } from '@/features/payments/usePlatformPayoutLedger';
import type { LedgerRow } from '@/features/payments/payoutLedger';
import { PlatformIncomeCard } from '@/features/financial/components/PlatformIncomeCard';
import { usePlatformFinancialOverview } from '@/features/financial/components/usePlatformFinancialOverview';
import type { OverviewChargeActivity } from './payoutLedgerEmptyState';
import { PayoutBrakeCard } from './PayoutBrakeCard';
import { LedgerError, LedgerSummary, LedgerTable, showLabel } from './PayoutLedgerTable';
import { WaitingForYouBlock } from './WaitingForYouBlock';

const MIN_PLATFORM_FEE_PERCENT = 0;
const MAX_PLATFORM_FEE_PERCENT = 20;
// Mirror PLATFORM_FEE_LIMITS in supabase/functions/_shared/platformFee.ts and
// the CHECK constraints added by migration 20260823140000.
const MAX_PLATFORM_FEE_FLAT_CENTS = 500;
const MAX_PLATFORM_FEE_MIN_CENTS = 2000;

/**
 * The percent field advertises `step={0.5}` — but `step` on `<input
 * type="number">` is only a spinner hint and a native-validation rule the app
 * never reads, and `platform_fee_percent` is `numeric(5,2)` with a range-only
 * CHECK. So an operator could type and save 14.25 or 3.33 (MYK9-197 review
 * round 2, S-4).
 *
 * That matters beyond tidiness: the client and server fee expressions are
 * duplicated, and the comments in both justify keeping integer math by claiming
 * only 14.5% and 17.5% can diverge from a float rate. That claim is TRUE on the
 * 0.5 grid and FALSE on the 0.01 grid, where 432 of 2001 reachable percents
 * diverge. Enforcing the step here is what makes the claim true rather than
 * aspirational — and it narrows the input to exactly what the UI implies.
 *
 * Multiples of 0.5 are exactly representable in binary, so `× 2` is exact and
 * this cannot reject a legitimate value through float error.
 */
const PLATFORM_FEE_PERCENT_STEP = 0.5;
function isPercentOnStep(percent: number): boolean {
  return Number.isInteger(percent / PLATFORM_FEE_PERCENT_STEP);
}

/**
 * Today as an ISO date.
 *
 * UTC, matching `computeSettleDate`'s UTC arithmetic and therefore the payout
 * cron — comparing like with like. The cost is that a US operator sees the
 * "Past due" badge from roughly 19:00 local the evening before, so it can fire
 * a few hours early. It cannot fire LATE, which is the direction that would
 * matter for a badge meaning "a cron did not run".
 */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function PlatformFeeCard() {
  // The query-state hook, NOT usePlatformFeeRates(): this card states the rates
  // as fact and gates Save on "did they change?", and both are wrong when they
  // were never read. The plain hook returns the fallback defaults while loading
  // and after a failed read, which would (a) print "Current fee: 7%" over an
  // unread row and (b) INVERT the Save gate — typing the true rate would look
  // unchanged and disable Save, while typing 7 would look like an edit.
  const { rates: currentRates, state: rateState } = usePlatformFeeRatesQuery();
  const updateFee = useUpdatePlatformFee();
  const [percentValue, setPercentValue] = useState<string>('');
  const [flatValue, setFlatValue] = useState<string>('');
  const [minValue, setMinValue] = useState<string>('');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null
  );

  // The fields are SEEDED ONCE and never re-adopt a later value.
  //
  // The previous design kept the input in sync with every refetch, and that one
  // idea produced four consecutive bugs: it clobbered in-progress edits, then
  // stranded the editor after a save, then flashed the pre-save rate over the
  // confirmation, then wedged permanently if another admin's value arrived
  // first. Each fix was a new guard on the same auto-adoption.
  //
  // All of that machinery defended against two admins editing the platform fee
  // at once — on a single-site-admin, pre-launch platform. Deleting the
  // adoption deletes the whole bug class, and costs a behaviour nobody is
  // positioned to observe.
  //
  // Divergence stays VISIBLE rather than silently resolved: the guidance line
  // below always shows the live fee straight from the query, so a fee changed
  // elsewhere appears there while the fields keep what was typed, and the Save
  // button names the fee it would actually write.
  //
  // `seeded` only ever goes false → true, so this render-phase adjustment
  // cannot oscillate.
  const [seeded, setSeeded] = useState(false);
  // Set the moment the admin types in ANY field. Distinguishes "the fields hold
  // what we seeded" from "the fields hold what a human is composing" — the only
  // reason clearing is ever unsafe.
  const [dirty, setDirty] = useState(false);

  if (!seeded && currentRates !== null) {
    setSeeded(true);
    setPercentValue(String(currentRates.percent));
    setFlatValue(String(currentRates.flatCents));
    setMinValue(String(currentRates.minCents));
  }

  // The rates stopped being readable. A bare number left in a field LABELLED
  // "Fee percent", beside a line saying the fee could not be loaded, is still
  // a claim — so it goes, unless a human typed it. An earlier revision cleared
  // unconditionally (destroying in-progress edits) and the revision after that
  // stopped clearing at all (restoring the stale claim); `dirty` is what makes
  // both properties available at once.
  if (
    currentRates === null &&
    seeded &&
    !dirty &&
    (percentValue !== '' || flatValue !== '' || minValue !== '')
  ) {
    setPercentValue('');
    setFlatValue('');
    setMinValue('');
  }

  const onEdit = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setDirty(true);
    setFeedback(null);
  };

  // No usable rates means no safe edit: an admin must never overwrite values the
  // page could not read. Every non-'ready' state disables the fields, including
  // the one where stale rates are still cached from an earlier successful read.
  const rateEditable = rateState === 'ready';

  const parsedPercent = Number(percentValue);
  const parsedFlat = Number(flatValue);
  const parsedMin = Number(minValue);
  const percentInvalid =
    percentValue.trim() === '' ||
    !Number.isFinite(parsedPercent) ||
    !isPercentOnStep(parsedPercent) ||
    parsedPercent < MIN_PLATFORM_FEE_PERCENT ||
    parsedPercent > MAX_PLATFORM_FEE_PERCENT;
  // Cents, not dollars: the columns are integer cents and the fee arithmetic is
  // integer cents, so asking for dollars here would insert a rounding step
  // between what the operator types and what the exhibitor is charged.
  const flatInvalid =
    flatValue.trim() === '' ||
    !Number.isInteger(parsedFlat) ||
    parsedFlat < 0 ||
    parsedFlat > MAX_PLATFORM_FEE_FLAT_CENTS;
  const minInvalid =
    minValue.trim() === '' ||
    !Number.isInteger(parsedMin) ||
    parsedMin < 0 ||
    parsedMin > MAX_PLATFORM_FEE_MIN_CENTS;
  const invalid = percentInvalid || flatInvalid || minInvalid;

  const nextRates: PlatformFeeRates = {
    percent: parsedPercent,
    flatCents: parsedFlat,
    minCents: parsedMin,
  };
  const unchanged =
    rateEditable &&
    currentRates !== null &&
    parsedPercent === currentRates.percent &&
    parsedFlat === currentRates.flatCents &&
    parsedMin === currentRates.minCents;

  const handleSave = () => {
    updateFee.mutate(nextRates, {
      onSuccess: saved => {
        // Show exactly what was written, and stop treating it as an unsaved
        // edit — it is now the persisted value, not something a human is still
        // composing.
        setPercentValue(String(saved.percent));
        setFlatValue(String(saved.flatCents));
        setMinValue(String(saved.minCents));
        setDirty(false);
        const message = `Platform fee updated to ${formatPlatformFeeLabel(saved)}`;
        setFeedback({ tone: 'success', message });
        toast.success(message);
      },
      onError: () => {
        const message = 'Could not update the platform fee. Try again.';
        setFeedback({ tone: 'error', message });
        toast.error(message);
      },
    });
  };

  return (
    <Card>
      <CardHeader>
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <Percent aria-hidden className="h-5 w-5" />
          Platform fee
        </h3>
        <CardDescription className="max-w-3xl leading-relaxed">
          The platform fee is added to every online entry checkout and shown in the cart as one
          line. It is the percent of the entry subtotal, plus a flat amount charged once per
          checkout, never less than the minimum. The flat amount mirrors Stripe&rsquo;s
          per-transaction cost, so the platform&rsquo;s take stops depending on how many entries an
          exhibitor puts in one cart; the minimum guards cheap entries. Leave the flat amount and
          the minimum at 0 to charge the percent alone. Updating takes effect immediately. No
          deployment is needed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="platform-fee-percent">Fee percent</Label>
            <div className="flex items-center gap-2">
              <Input
                id="platform-fee-percent"
                type="number"
                min={MIN_PLATFORM_FEE_PERCENT}
                max={MAX_PLATFORM_FEE_PERCENT}
                step={0.5}
                value={percentValue}
                onChange={e => onEdit(setPercentValue)(e.target.value)}
                aria-invalid={percentInvalid}
                aria-describedby="platform-fee-guidance"
                disabled={!rateEditable}
                className="h-11 w-28"
              />
              <span className="text-muted-foreground">%</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="platform-fee-flat">Flat amount per checkout</Label>
            <div className="flex items-center gap-2">
              <Input
                id="platform-fee-flat"
                type="number"
                min={0}
                max={MAX_PLATFORM_FEE_FLAT_CENTS}
                step={1}
                value={flatValue}
                onChange={e => onEdit(setFlatValue)(e.target.value)}
                aria-invalid={flatInvalid}
                aria-describedby="platform-fee-guidance"
                disabled={!rateEditable}
                className="h-11 w-28"
              />
              <span className="text-muted-foreground">¢</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="platform-fee-min">Minimum fee</Label>
            <div className="flex items-center gap-2">
              <Input
                id="platform-fee-min"
                type="number"
                min={0}
                max={MAX_PLATFORM_FEE_MIN_CENTS}
                step={1}
                value={minValue}
                onChange={e => onEdit(setMinValue)(e.target.value)}
                aria-invalid={minInvalid}
                aria-describedby="platform-fee-guidance"
                disabled={!rateEditable}
                className="h-11 w-28"
              />
              <span className="text-muted-foreground">¢</span>
            </div>
          </div>
          <Button
            className="min-h-11"
            onClick={handleSave}
            disabled={!rateEditable || invalid || unchanged || updateFee.isPending}
          >
            {updateFee.isPending
              ? 'Updating fee…'
              : invalid || unchanged
                ? 'Update fee'
                : `Update fee to ${formatPlatformFeeLabel(nextRates)}`}
          </Button>
        </div>
        <p
          id="platform-fee-guidance"
          className={
            rateState === 'unavailable' || rateState === 'absent' || (rateEditable && invalid)
              ? 'text-sm text-destructive'
              : 'text-sm text-muted-foreground'
          }
        >
          {/* Order matters: an unread fee is reported BEFORE any judgement about
              the typed values, because "is this valid?" and "has this changed?"
              are both meaningless without a fee to compare against. */}
          {rateState === 'unavailable' ? (
            'The current fee could not be loaded, so it cannot be changed here. Restart the app to try again.'
          ) : rateState === 'absent' ? (
            'No platform fee is set. Contact support before charging entries.'
          ) : rateState === 'loading' ? (
            'Loading the current fee…'
          ) : percentInvalid ? (
            `Enter a percent between ${MIN_PLATFORM_FEE_PERCENT} and ${MAX_PLATFORM_FEE_PERCENT}, ` +
            `in steps of ${PLATFORM_FEE_PERCENT_STEP}.`
          ) : flatInvalid ? (
            `Enter a flat amount in whole cents between 0 and ${MAX_PLATFORM_FEE_FLAT_CENTS}.`
          ) : minInvalid ? (
            `Enter a minimum fee in whole cents between 0 and ${MAX_PLATFORM_FEE_MIN_CENTS}.`
          ) : (
            <>
              Current fee:{' '}
              <span className="font-medium text-foreground">
                {currentRates === null ? '' : formatPlatformFeeLabel(currentRates)}
              </span>
            </>
          )}
        </p>
        {feedback && (
          <p
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={
              feedback.tone === 'error' ? 'text-sm text-destructive' : 'text-sm text-success'
            }
          >
            {feedback.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function RefundDecisionAdvisory({ rows }: { rows: LedgerRow[] }) {
  const unresolvedRows = rows.filter(row => row.unresolvedRefundDecisionCount > 0);
  if (unresolvedRows.length === 0) return null;

  const total = unresolvedRows.reduce((sum, row) => sum + row.unresolvedRefundDecisionCount, 0);

  return (
    <Alert className="border-warning/30 bg-warning/10">
      <AlertTriangle className="h-4 w-4 !text-warning" aria-hidden="true" />
      <AlertDescription className="space-y-2">
        <p>
          {total} pulled {total === 1 ? 'entry' : 'entries'} with unresolved refund decisions.
          Resolve before payout or record the decision outside myK9.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {unresolvedRows.map(row =>
            row.showUnavailable ? (
              /* No link for a show we could not read. Entry Management resolves
                 the URL's show through the same reads that failed here, so the
                 page would load with nothing selected — an affordance that
                 cannot work is worse than none, because the operator spends the
                 trip before learning that. */
              <span key={row.showId} className="font-medium">
                {showLabel(row)} ({row.unresolvedRefundDecisionCount})
                <span className="text-muted-foreground"> — show record unavailable</span>
              </span>
            ) : (
              <Link
                key={row.showId}
                className="font-medium text-primary underline underline-offset-4"
                to={`/shows/${encodeURIComponent(row.showId)}/entries?tab=exceptions&exception=pulls`}
                aria-label={`Review pulled entries for ${showLabel(row)}`}
              >
                {showLabel(row)} ({row.unresolvedRefundDecisionCount})
              </Link>
            )
          )}
        </div>
      </AlertDescription>
    </Alert>
  );
}

export default function PayoutLedgerPage() {
  const { data: ledger, isLoading, isError, fetchStatus, refetch } = usePlatformPayoutLedger();
  const rows = ledger?.rows;

  /* Same query key as PlatformIncomeCard above, so this shares that card's
     cache entry rather than issuing a second reconciliation read. Loading, a
     failed read and a paused (offline) query all collapse to 'unknown' — an
     unread total must never be spoken of as zero.

     GROSS, not the displayed "Online collected". Collected is net of both
     refund kinds (financialSummary.ts `derivePlatformIncome`), so a fully
     refunded history nets to zero and would be reported as "no online payments
     yet" — a false claim about money that was charged and handed back. Gross is
     reconstructed by re-adding exactly what that line subtracts; both addends
     are already on this object, so nothing new is fetched or derived. */
  const overview = usePlatformFinancialOverview();
  const platformIncome = overview.data?.summary.platformIncome;
  const overviewCharges: OverviewChargeActivity =
    overview.isLoading || overview.isError || !platformIncome
      ? { status: 'unknown' }
      : {
          status: 'known',
          grossChargedCents:
            platformIncome.onlineCollectedCents +
            platformIncome.refundedCents +
            platformIncome.makeWholeRefundedCents,
        };

  // Surface load failures without leaving the page blank (often RLS — only site
  // admins may read the cross-club entries/payouts this ledger joins).
  useEffect(() => {
    if (isError) toast.error('Could not load the payout ledger.');
  }, [isError]);

  return (
    <div className="container mx-auto max-w-6xl space-y-8 px-4 py-7 sm:px-6 sm:py-8">
      <header className="flex items-start gap-3">
        <Wallet aria-hidden className="mt-1 h-6 w-6 shrink-0 text-primary" />
        <div>
          <h1 className="text-[25px] font-medium tracking-[-0.018em]">Payments &amp; payouts</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Platform income, fee settings, and money owed to clubs.
          </p>
        </div>
      </header>

      {/* First on the page (owner decision, 2026-11-27): every refund and payout
          waiting for a yes. Outside the ledger's states, like the brake: a
          failed ledger read says so inside the block and never hides refunds. */}
      <WaitingForYouBlock
        ledger={{ rows, isLoading, isError, fetchStatus, onRetry: () => void refetch() }}
      />

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Platform income</h2>
        <PlatformIncomeCard />
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Payout ledger</h2>
        {/* Outside the ledger's states on purpose: the brake must stay
            reachable when the ledger cannot load (MYK9-2171). */}
        {/* A failed refetch keeps the last good data beside isError; the tally
            is evidence for switching the brake off, so a failed read hides it. */}
        <PayoutBrakeCard payouts={isError ? undefined : ledger?.payouts} />
        {isLoading ? (
          <div className="space-y-3" role="status" aria-label="Loading payout ledger">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : isError || !rows ? (
          /* `!rows` is NOT redundant with isError. networkMode:'online'
             (queryClient.ts:61) PAUSES a query with no connectivity, and a paused
             query is neither loading nor errored — react-query computes
             `isLoading = isPending && isFetching`, and a paused query is not
             fetching. So a cold offline load arrives here as
             isLoading:false / isError:false / data:undefined, and `rows ?? []`
             would render "Outstanding to clubs $0.00" and "No online payments
             yet": the platform owes nothing, stated as fact, because we never
             asked. PlatformIncomeCard above already guards `isError || !data`. */
          <LedgerError onRetry={() => void refetch()} />
        ) : (
          <>
            <LedgerSummary rows={rows} />
            <RefundDecisionAdvisory rows={rows} />
            <LedgerTable rows={rows} today={todayIso()} overviewCharges={overviewCharges} />
          </>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold">Checkout settings</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Change the fee added to new online entry checkouts.
          </p>
        </div>
        <PlatformFeeCard />
      </section>
    </div>
  );
}
