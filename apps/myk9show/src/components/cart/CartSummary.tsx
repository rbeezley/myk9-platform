/**
 * Cart Summary
 *
 * Displays cart totals breakdown and checkout button.
 * Shows entry fees, platform fee, and total.
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CreditCard,
  RefreshCw,
  AlertCircle,
  ClipboardList,
  ArrowRight,
  Loader2,
  Lock,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { useCartStore } from '@/store/cartStore';
import { calculatePlatformFeeCents, formatCartCurrency } from '@/store/cartStore.helpers';
import { usePlatformFeeRates } from '@/hooks/queries/usePlatformFeeRates';
import { WithdrawalPolicyDisclosure } from '@/features/payments/WithdrawalPolicyDisclosure';
import { PlatformFeeSplitLines } from '@/features/payments/PlatformFeeSplitLines';
import type { CartFulfillmentView } from '@/features/payments/cartFulfillmentView';
import { CHECKOUT_HOLD_PAY_LINE } from '@/features/payments/checkoutHold';
import { blockedCartKind } from '@/features/payments/cartFullReasonCopy';
import { resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { MAX_TIMEOUT_MS } from '@/features/_shared/landing/entryOpenBoundary';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';

interface CartSummaryProps {
  onCheckout: () => void;
  onContinueShopping?: () => void;
  isCheckingOut?: boolean;
  /**
   * Per-line fulfillment for this cart (MYK9-122). When supplied, only payable
   * lines are totalled and waitlist requests are disclosed separately, so the
   * amount shown here is the amount actually charged. Omit to total every line.
   */
  fulfillment?: CartFulfillmentView;
  /**
   * True when class availability could not be loaded at all. Distinguishes a
   * permanent failure from the transient "still loading" state, so the button
   * does not sit on a spinner label forever.
   */
  capacityUnavailable?: boolean;
  /**
   * Retry the class-availability query. Optional so existing call sites keep
   * working; when supplied, a failed capacity load offers a one-tap retry
   * instead of telling the exhibitor to reload a checkout page - the one
   * instruction someone mid-purchase is least willing to follow, because it
   * reads as "you may lose your cart".
   */
  onRetryCapacity?: () => void;
  className?: string;
}

export function CartSummary({
  onCheckout,
  onContinueShopping,
  isCheckingOut = false,
  fulfillment,
  capacityUnavailable = false,
  onRetryCapacity,
  className,
}: CartSummaryProps) {
  const navigate = useNavigate();
  const cart = useCartStore(state => state.cart);
  const getTotalEntryFees = useCartStore(state => state.getTotalEntryFees);
  const getItemCount = useCartStore(state => state.getItemCount);
  const feeRates = usePlatformFeeRates();
  // MYK9-2340: a line add or remove still saving means the list on screen may
  // not be the cart the server will charge, so Pay waits for the save to land.
  const cartWritesPending = useCartStore(state => state.pendingCartWrites > 0);

  // INTENT: Entry carts are a calm flow, not a time-pressured checkout: no
  // ticking countdown, and nothing strands the user by redirecting to /shows
  // mid-payment (UX walk remediation 4.B). MYK9-1012 removed the cart timer
  // (owner approved 2026-10-05): it had no job left. A cart's spots are held
  // only from the Pay click until its Stripe page expires (the line under the
  // Pay button says so), and a lapsed cart is simply saved: stripe-checkout
  // reactivates it at Pay and re-checks every spot then. The old near-expiry
  // heads-up and its one-tap extend promised a hold the cart timer never had,
  // so they are gone, and Pay is never disabled for a lapsed cart.

  // exhibitor-ux-remediation (cart-integrity): a cart drafted before entries
  // closed must never let checkout proceed — the audit found a week-old draft
  // with a live "Pay and confirm" button for a show whose entries had closed.
  //
  // This is an ADVISORY client gate; the server guard on entry submission stays the
  // authority. It reads the same moment the server does (MYK9-2688): the show's close day
  // and close time plus one minute, in the show's entry-window zone (its first trial's),
  // through the shared `resolveEntryWindow`, never the exhibitor's local calendar day. A show
  // with no stored time closes at the end of its close day, as before. A timeout
  // at the closing instant re-evaluates so a cart left open across the boundary self-corrects
  // rather than staying enabled until reload (Date.now() can't be read in the render body — the React Compiler
  // purity rule flags it).
  const [now, setNow] = useState(() => Date.now());
  const entryCloseDate = cart?.show?.entry_close_date ?? null;
  const entryCloseTime = cart?.show?.entry_close_time ?? null;
  const showTrials = cart?.show?.trials;
  const closesAtMs = useMemo(
    () =>
      entryCloseDate
        ? (resolveEntryWindow(
            { entryCloseDate, entryCloseTime },
            getEntryWindowTimezone(showTrials)
          ).closesAt?.getTime() ?? null)
        : null,
    [entryCloseDate, entryCloseTime, showTrials]
  );
  // One timeout at the closing instant (re-armed after each wake), so Pay turns off at the
  // moment the server starts refusing rather than up to a minute later.
  useEffect(() => {
    // Wake for any close the stored clock has not reached, even one refreshed data has already
    // put in the past, so Pay never stays on behind a stale clock.
    if (closesAtMs === null || closesAtMs <= now) return;
    const wait = Math.max(0, closesAtMs - Date.now());
    const id = setTimeout(() => setNow(Date.now()), Math.min(wait + 250, MAX_TIMEOUT_MS));
    return () => clearTimeout(id);
  }, [closesAtMs, now]);

  const entriesClosed = closesAtMs !== null && now >= closesAtMs;

  const itemCount = getItemCount();
  // MYK9-122: only payable lines may move the amount charged. A full class is a
  // waitlist REQUEST — it is disclosed on its own line at $0.00 due now, never
  // folded into the total and then silently dropped at checkout.
  const payableCount = fulfillment ? fulfillment.payableItems.length : itemCount;
  const waitlistCount = fulfillment?.waitlistItems.length ?? 0;
  const blockedCount = fulfillment?.blockedItems.length ?? 0;
  // MYK9-3355: a line crowded out by earlier entries in this cart is not a closed wait list.
  const blockedKind = fulfillment
    ? blockedCartKind(fulfillment.blockedItems, fulfillment.fullReasonByItemId)
    : 'no-waitlist';
  const subtotal = fulfillment ? fulfillment.payableSubtotalCents : getTotalEntryFees();
  // Recompute fee + total from the live rates (the store bakes the fallback
  // defaults; the server charges the platform_settings rates this hook reads).
  const platformFee = calculatePlatformFeeCents(subtotal, feeRates);
  const total = subtotal + platformFee;
  // Availability has not resolved yet, so the payable total is not final.
  const capacityUnknown = fulfillment ? !fulfillment.capacityKnown : false;
  const capacityPending = capacityUnknown && !capacityUnavailable;
  const capacityFailed = capacityUnknown && capacityUnavailable;
  const waitlistOnly = payableCount === 0 && waitlistCount > 0;
  // The Pay button is live and charges for at least one spot.
  const canPayForSpots =
    payableCount > 0 && !entriesClosed && blockedCount === 0 && !capacityUnknown;

  const handleCheckout = () => {
    onCheckout();
  };

  const handleContinueShopping = () => {
    if (onContinueShopping) {
      onContinueShopping();
    } else {
      navigate('/shows');
    }
  };

  if (!cart || itemCount === 0) {
    return null;
  }

  return (
    <Card className={cn('', className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2">
          <ClipboardList className="h-5 w-5" />
          Order Summary
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Entries-closed notice: a closed show can never be paid for. */}
        {entriesClosed && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive">
            <Lock className="h-5 w-5 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-medium">Entries are closed for this show</p>
              <p className="text-xs mt-0.5">
                This entry can no longer be paid for online. Contact the show secretary for
                late-entry help, or remove it and keep shopping.
              </p>
            </div>
          </div>
        )}

        <Separator />

        {/* Full-but-blocked lines stop checkout, so say so before the button is
            pressed rather than after (MYK9-122). */}
        {blockedCount > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive">
            <AlertCircle className="h-5 w-5 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-medium">
                {blockedKind === 'no-waitlist'
                  ? `${blockedCount === 1 ? 'A class is' : `${blockedCount} classes are`} full and not accepting waitlist entries`
                  : blockedKind === 'taken-by-cart'
                    ? 'Your entry has more classes than the spots left'
                    : `${blockedCount === 1 ? 'A class has' : `${blockedCount} classes have`} no spot for this entry`}
              </p>
              <p className="text-xs mt-0.5">
                Remove {blockedCount === 1 ? 'it' : 'them'} from your entry to continue to payment.
              </p>
            </div>
          </div>
        )}

        {/* Totals Breakdown */}
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">
              Entry Fees ({payableCount} {payableCount === 1 ? 'entry' : 'entries'})
            </span>
            <span>{formatCartCurrency(subtotal)}</span>
          </div>
          {waitlistCount > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Waitlist requests ({waitlistCount})</span>
              <span className="text-muted-foreground">
                No payment now. We check space when you submit.
              </span>
            </div>
          )}
          {/* MYK9-229: the fee, split into card processing and myK9Show's
              share. Both parts are derived from the same
              `calculatePlatformFeeCents` that prices the charge, so the
              disclosure can never total a different number than the fee. */}
          <PlatformFeeSplitLines
            subtotalCents={subtotal}
            rates={feeRates}
            showExplanation={false}
          />
          <Separator />
          {/* State the amount whenever it is known. A waitlist line contributes
              $0 to what is payable now, so `total` is exact even with waitlist
              requests present - printing "Pending" here hid a figure the page
              had already computed, and disagreed with the Pay button directly
              below it, which showed the real number. "Pending" is reserved for
              the genuinely unknown case, where capacity has not resolved. */}
          <div className="flex justify-between text-xl font-semibold">
            <span>
              {capacityUnknown ? 'Total (pending)' : waitlistCount > 0 ? 'Due now' : 'Total'}
            </span>
            <span>{capacityUnknown ? 'Pending' : formatCartCurrency(total)}</span>
          </div>
          {/* Until availability resolves, no line has been judged against real
              capacity — so this figure is not yet a claim about what is due. */}
          {capacityUnknown && (
            <p className="text-xs text-muted-foreground">
              {waitlistCount > 0
                ? 'Final availability and payment status are confirmed at submission.'
                : capacityFailed
                  ? 'We could not check which classes are still open, so this amount is not final.'
                  : 'Still checking which classes are still open. This amount will drop if a class turns out to be full.'}
            </p>
          )}
        </div>

        {/* Show Info */}
        {cart.show && (
          <div className="pt-2 text-sm text-muted-foreground">
            <p>
              Entering: <span className="font-medium text-foreground">{cart.show.name}</span>
            </p>
          </div>
        )}

        {/* Withdrawal refund policy — disclosed before payment */}
        {cart.show?.id && <WithdrawalPolicyDisclosure showId={cart.show.id} className="pt-1" />}
      </CardContent>

      <CardFooter className="flex-col gap-2 pt-0">
        <Button
          onClick={handleCheckout}
          disabled={
            isCheckingOut ||
            cartWritesPending ||
            itemCount === 0 ||
            entriesClosed ||
            blockedCount > 0 ||
            capacityUnknown
          }
          // The label is the longest in the app ("Pay $1,234.50 and confirm
          // entries", plus a waitlist suffix at its fullest) and it renders in
          // the narrow order-summary column. `lg` is `h-11 px-8` under a base
          // `whitespace-nowrap`, so the text ran past the rounded edge.
          // `touch` is the variant that already grows with its content, and it
          // carries docs/INTENT.md's preferred 48px tablet target.
          className="w-full whitespace-normal text-base text-center"
          size="touch"
        >
          {isCheckingOut ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Processing...
            </>
          ) : entriesClosed ? (
            <>
              <Lock className="h-4 w-4 mr-2" />
              Entries closed. Cannot pay online
            </>
          ) : capacityPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Checking class availability…
            </>
          ) : capacityFailed ? (
            <>
              <AlertCircle className="h-4 w-4 mr-2" />
              Class availability unavailable
            </>
          ) : blockedCount > 0 ? (
            <>
              <AlertCircle className="h-4 w-4 mr-2" />
              Remove the {blockedKind === 'no-waitlist' ? 'full' : 'marked'}{' '}
              {blockedCount === 1 ? 'class' : 'classes'} to continue
            </>
          ) : waitlistOnly ? (
            <>
              <CreditCard className="h-4 w-4 mr-2" />
              Join the waitlist ({waitlistCount} {waitlistCount === 1 ? 'request' : 'requests'})
            </>
          ) : (
            <>
              <CreditCard className="h-4 w-4 mr-2" />
              Pay {formatCartCurrency(total)} and confirm {payableCount === 1 ? 'entry' : 'entries'}
              {waitlistCount > 0 &&
                ` · ${waitlistCount} waitlist ${waitlistCount === 1 ? 'request' : 'requests'}`}
            </>
          )}
        </Button>
        {/* MYK9-1012: Pay holds the payable lines' spots until the Stripe page
            expires. Said only where Pay charges for spots. */}
        {canPayForSpots && (
          <p className="text-center text-xs text-muted-foreground">{CHECKOUT_HOLD_PAY_LINE}</p>
        )}
        {capacityFailed && onRetryCapacity && (
          <Button variant="outline" onClick={onRetryCapacity} className="min-h-11 w-full">
            <RefreshCw className="h-4 w-4 mr-2" />
            Check availability again
          </Button>
        )}
        <Button variant="outline" onClick={handleContinueShopping} className="min-h-11 w-full">
          Continue Shopping
          <ArrowRight className="h-4 w-4 ml-2" />
        </Button>
      </CardFooter>
    </Card>
  );
}

export default CartSummary;
