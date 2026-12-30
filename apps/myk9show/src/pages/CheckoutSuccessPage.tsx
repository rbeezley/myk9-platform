/** Verifies the Stripe return and shows entry confirmation. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { CheckCircle, Receipt, Calendar, Dog, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import { type CheckoutVerificationResult } from '@/lib/stripe';
import { useCartStore } from '@/store/cartStore';
import { supabase } from '@/lib/supabase';
import {
  type CartSplitCheckoutSummary,
  readCartSplitCheckoutSummary,
} from '@/features/payments/cartSplitCheckoutStorage';
import {
  BACKGROUND_RECHECK_INTERVAL_MS,
  MAX_BACKGROUND_RECHECKS,
  checkCheckoutSession,
  pollCheckoutSession,
} from '@/features/payments/checkoutVerification';
import { CheckoutVerificationIssueCard } from '@/features/payments/CheckoutVerificationIssueCard';
import { overflowRefundMessage } from '@/features/payments/overflowRefundCopy';
import { CONFIRMATION_NUMBER_LABEL } from '@/features/registration/confirmationNumberDisplay';
import {
  retireDraftsForCheckout,
  retireWaitlistDraftsForCheckout,
} from '@/features/registration/retireDraftsForCheckout';
import { EntryStatus } from '@/types/show-registration-types';
import { formatCents } from '@/lib/format/cents';

interface EntryDetails {
  id: string;
  dog_name: string;
  class_name: string;
  class_level: string | null;
  // Armband is claimed at registration (per dog, per show), so it is usually
  // already known here. Null only when the claim failed or hasn't run yet.
  armband_number: string | null;
  /** Raw `entries.entry_status`: paying does not accept an entry (MYK9-1896). */
  entry_status: string | null;
}

type SuccessfulCheckoutVerification = Extract<CheckoutVerificationResult, { success: true }>;
type VerificationIssue = Extract<CheckoutVerificationResult, { success: false }>;

function PaymentReferenceDetail({
  details,
}: {
  details: { paymentReference?: string; confirmationNumber?: string } | null;
}) {
  if (!details?.paymentReference || details.confirmationNumber) return null;
  return (
    <p className="text-center text-xs text-muted-foreground break-all">
      Payment reference: {details.paymentReference}
    </p>
  );
}

function paymentReferenceField(id: string | undefined): { paymentReference?: string } {
  return id ? { paymentReference: id } : {};
}

export default function CheckoutSuccessPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const sessionId = searchParams.get('session_id');
  const isWaitlistOnly = searchParams.get('waitlist') === '1';
  const splitCheckoutId = searchParams.get('split');
  const [splitSummary, setSplitSummary] = useState<CartSplitCheckoutSummary | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  // True once the bounded background timer chain has spent its budget — the
  // card must stop claiming automatic checking (focus/manual still re-verify).
  const [backgroundRecheckExhausted, setBackgroundRecheckExhausted] = useState(false);
  const [verificationIssue, setVerificationIssue] = useState<VerificationIssue | null>(null);
  const [orderDetails, setOrderDetails] = useState<{
    orderId?: string;
    showName?: string;
    showId?: string;
    totalAmountCents?: number;
    entryIds?: string[];
    checkoutOutcome?: 'paid_entries' | 'full_overflow_refund';
    refundAmount?: number;
    refundStatus?: 'issued' | 'processing';
    confirmationNumber?: string;
    paymentReference?: string;
  } | null>(null);
  const [entries, setEntries] = useState<EntryDetails[]>([]);

  const activeCartId = useCartStore(state => state.cart?.id ?? null);
  const resetCart = useCartStore(state => state.reset);
  const activeCartIdRef = useRef(activeCartId);
  const verificationGenerationRef = useRef(0);
  // Shared by the manual button AND the background re-check chain: at most one
  // verification request in flight, whoever started it (review round 2).
  const statusCheckInFlightRef = useRef(false);
  // Once a verification SUCCEEDS, late-arriving failure responses from any
  // overlapping check must not reopen the issue card.
  const verificationSettledRef = useRef(false);
  activeCartIdRef.current = activeCartId;

  const completeCheckout = useCallback(
    (result: SuccessfulCheckoutVerification, generation: number) => {
      if (verificationGenerationRef.current !== generation) return;
      verificationSettledRef.current = true;

      const nextSplitSummary = splitCheckoutId
        ? readCartSplitCheckoutSummary(splitCheckoutId)
        : null;
      setOrderDetails({
        ...(result.orderId !== undefined && { orderId: result.orderId }),
        ...(result.showName !== undefined && { showName: result.showName }),
        ...(result.showId !== undefined && { showId: result.showId }),
        ...(result.totalAmountCents !== undefined && { totalAmountCents: result.totalAmountCents }),
        ...(result.entryIds !== undefined && { entryIds: result.entryIds }),
        ...(result.checkoutOutcome !== undefined && {
          checkoutOutcome: result.checkoutOutcome,
        }),
        ...(result.refundAmount !== undefined && { refundAmount: result.refundAmount }),
        ...(result.refundStatus !== undefined && { refundStatus: result.refundStatus }),
        ...(result.confirmationNumber !== undefined && {
          confirmationNumber: result.confirmationNumber,
        }),
        ...paymentReferenceField(result.paymentReference),
      });
      if (
        nextSplitSummary &&
        nextSplitSummary.showId === result.showId &&
        nextSplitSummary.confirmedEntryCount === (result.entryIds?.length ?? 0)
      ) {
        setSplitSummary(nextSplitSummary);
      } else {
        setSplitSummary(null);
      }

      setVerificationIssue(null);
      setIsLoading(false);
      if (nextSplitSummary) retireWaitlistDraftsForCheckout(nextSplitSummary);
      const currentCartId = activeCartIdRef.current;
      if (!currentCartId || (result.cartId && currentCartId === result.cartId)) {
        resetCart();
      }

      if (result.entryIds && result.entryIds.length > 0) {
        const entryIds = result.entryIds;
        void (async () => {
          try {
            const { data } = await supabase
              .from('entries')
              .select(
                `
                  id,
                  armband,
                  entry_status,
                  dog_id,
                  class_id,
                  dogs:dog_id (name, call_name),
                  classes:class_id (name, level)
                `
              )
              .in('id', entryIds);

            if (data && verificationGenerationRef.current === generation) {
              setEntries(
                data.map(e => ({
                  id: e.id,
                  dog_name:
                    (e.dogs as { call_name?: string; name: string })?.call_name ||
                    (e.dogs as { name: string })?.name ||
                    'Unknown',
                  class_name: (e.classes as { name: string })?.name || 'Unknown',
                  class_level: (e.classes as { level?: string })?.level || null,
                  armband_number: (e.armband as string | null) ?? null,
                  entry_status: (e.entry_status as string | null) ?? null,
                }))
              );
              // MYK9-509: the draft survives the cart hand-off so a CANCELLED
              // checkout can resume; a verified SUCCESS is where those lines
              // are really filed. Per line, not by clearing the bucket: a dog
              // with one paid and one denied class keeps the denied line.
              // AFTER setEntries: draft bookkeeping must never delay, or on a
              // slow session lookup withhold, the confirmation the exhibitor
              // came here to read.
              await retireDraftsForCheckout(result.showId, data);
            }
          } catch {
            // Payment confirmation is authoritative; entry details are optional.
          }
        })();
      }
    },
    [resetCart, splitCheckoutId]
  );

  useLayoutEffect(() => {
    const generation = verificationGenerationRef.current + 1;
    verificationGenerationRef.current = generation;
    verificationSettledRef.current = false;
    const abortController = new AbortController();
    setIsLoading(true);
    setIsCheckingStatus(false);
    setBackgroundRecheckExhausted(false);
    setVerificationIssue(null);
    setOrderDetails(null);
    setEntries([]);
    setSplitSummary(null);

    const verifyPayment = async () => {
      if (!sessionId) {
        const pendingSummary = splitCheckoutId
          ? readCartSplitCheckoutSummary(splitCheckoutId)
          : null;
        if (isWaitlistOnly && pendingSummary && pendingSummary.confirmedEntryCount === 0) {
          setOrderDetails({
            showId: pendingSummary.showId,
          });
          setSplitSummary(pendingSummary);
          retireWaitlistDraftsForCheckout(pendingSummary);
          resetCart();
          setIsLoading(false);
          return;
        }
        setVerificationIssue({
          success: false,
          verificationStatus: 'unavailable',
          error: isWaitlistOnly
            ? 'We could not show your waitlist confirmation. No payment was submitted.'
            : 'No checkout session was found, so we could not confirm this payment.',
        });
        setIsLoading(false);
        return;
      }

      const result = await pollCheckoutSession(sessionId, abortController.signal);
      if (!result || verificationGenerationRef.current !== generation) return;
      if (result.success) {
        completeCheckout(result, generation);
      } else {
        setVerificationIssue(result);
        setIsLoading(false);
      }
    };

    void verifyPayment();

    return () => {
      if (verificationGenerationRef.current === generation) {
        verificationGenerationRef.current += 1;
      }
      statusCheckInFlightRef.current = false;
      abortController.abort();
    };
  }, [completeCheckout, isWaitlistOnly, resetCart, sessionId, splitCheckoutId]);

  // MYK9-207: once the initial 30s poll parks in a maybe-still-resolving state,
  // keep re-checking slowly in the background and re-verify when the tab
  // regains focus — a phone returning from a wallet sheet is exactly the
  // resumed-tab case. Bounded (MAX_BACKGROUND_RECHECKS) so an abandoned tab
  // eventually goes quiet; the manual button remains past that point.
  const parkedStatus = verificationIssue?.verificationStatus;
  const shouldBackgroundRecheck =
    Boolean(sessionId) &&
    (parkedStatus === 'processing' ||
      parkedStatus === 'not_found' ||
      parkedStatus === 'unavailable');

  useEffect(() => {
    if (!shouldBackgroundRecheck || !sessionId) return;

    const generation = verificationGenerationRef.current;
    let cancelled = false;
    let scheduledChecks = 0;
    let checkInFlight = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const runCheck = async () => {
      if (cancelled || verificationGenerationRef.current !== generation) return;
      // Serialize against BOTH the manual button and other background/focus
      // triggers — at most one verification request in flight, ever.
      if (checkInFlight) return;
      if (statusCheckInFlightRef.current) {
        scheduleNext();
        return;
      }
      checkInFlight = true;
      statusCheckInFlightRef.current = true;
      // Surface the shared in-flight state on the manual button: while a
      // background check runs, the button reads "Checking…" and disables
      // instead of silently swallowing a click (review round 4).
      setIsCheckingStatus(true);
      try {
        const result = await checkCheckoutSession(sessionId);
        if (cancelled || verificationGenerationRef.current !== generation) return;
        if (result.success) {
          completeCheckout(result, generation);
          return;
        }
        // A success from any overlapping check settles the page for good — a
        // late failure must not reopen the issue card.
        if (verificationSettledRef.current) return;
        setVerificationIssue(result);
        scheduleNext();
      } finally {
        checkInFlight = false;
        statusCheckInFlightRef.current = false;
        if (!cancelled && verificationGenerationRef.current === generation) {
          setIsCheckingStatus(false);
        }
      }
    };

    const scheduleNext = () => {
      if (cancelled) return;
      if (scheduledChecks >= MAX_BACKGROUND_RECHECKS) {
        // Budget spent: stop the timer chain and let the card stop claiming
        // automatic checking. Focus re-verify is DELIBERATELY not capped —
        // it costs a deliberate user action (same class as the manual
        // button), is serialized, and the phone-out-of-the-pocket-later
        // case is the very scenario MYK9-207 exists for.
        setBackgroundRecheckExhausted(true);
        return;
      }
      scheduledChecks += 1;
      // Replace, never stack: a focus-triggered check that fails would
      // otherwise add a second pending timer alongside the scheduled one.
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => void runCheck(), BACKGROUND_RECHECK_INTERVAL_MS);
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') void runCheck();
    };

    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('focus', onFocusOrVisible);
    scheduleNext();

    return () => {
      cancelled = true;
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('focus', onFocusOrVisible);
    };
  }, [shouldBackgroundRecheck, sessionId, completeCheckout]);

  const handleCheckPaymentStatus = async () => {
    if (!sessionId || statusCheckInFlightRef.current) return;

    statusCheckInFlightRef.current = true;
    const generation = verificationGenerationRef.current;
    setIsCheckingStatus(true);

    try {
      const result = await checkCheckoutSession(sessionId);
      if (verificationGenerationRef.current !== generation) return;
      if (result.success) {
        completeCheckout(result, generation);
      } else if (!verificationSettledRef.current) {
        setVerificationIssue(result);
      }
    } finally {
      if (verificationGenerationRef.current === generation) {
        statusCheckInFlightRef.current = false;
        setIsCheckingStatus(false);
      }
    }
  };

  const formatCurrency = formatCents;
  const paidEntryCount = orderDetails?.entryIds?.length ?? entries.length;
  const confirmedEntryCount = splitSummary?.confirmedEntryCount ?? paidEntryCount;
  const waitlistEntries = splitSummary?.waitlistEntries ?? [];
  const isWaitlistOnlySuccess = confirmedEntryCount === 0 && waitlistEntries.length > 0;
  const isFullOverflowRefund = orderDetails?.checkoutOutcome === 'full_overflow_refund';
  // "Paid stays pending": payment never accepts an entry, so "confirmed" is said
  // only when every entry shown is accepted, the receipt step's own test.
  const allEntriesAccepted =
    entries.length > 0 && entries.every(e => e.entry_status === EntryStatus.ACCEPTED);
  const pageTitle = isWaitlistOnlySuccess
    ? 'Added to Waitlist'
    : isFullOverflowRefund
      ? 'Payment Refunded'
      : 'Entry Submitted Successfully!';
  const pageDescription = isWaitlistOnlySuccess
    ? 'Your waitlist request has been recorded for the full classes in this entry.'
    : isFullOverflowRefund
      ? 'The remaining spots filled before your paid entries could be created.'
      : allEntriesAccepted
        ? 'Your payment has been recorded and your entries are confirmed.'
        : 'Your payment has been recorded. The show secretary will review your entries.';

  if (isLoading) {
    return (
      <div className="bg-background pt-6">
        <div className="max-w-2xl mx-auto px-4 py-16">
          <Card role="status" aria-label="Verifying payment">
            <CardContent className="py-16 text-center">
              <Skeleton className="mx-auto mb-4 h-12 w-12 rounded-full" />
              <p className="font-medium">Checking your payment status</p>
              <p className="mt-2 text-sm text-muted-foreground">This can take up to 30 seconds.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (verificationIssue) {
    return (
      <CheckoutVerificationIssueCard
        issue={verificationIssue}
        {...(isWaitlistOnly &&
          !sessionId && { titleOverride: 'Waitlist Confirmation Unavailable' })}
        canCheckStatus={shouldBackgroundRecheck}
        isCheckingStatus={isCheckingStatus}
        warnAgainstNewPayment={shouldBackgroundRecheck}
        autoRecheckActive={shouldBackgroundRecheck && !backgroundRecheckExhausted}
        onCheckStatus={handleCheckPaymentStatus}
      />
    );
  }

  return (
    <div className="bg-background pt-6">
      <div className="max-w-2xl mx-auto px-4 py-16">
        <Card>
          <CardHeader className="text-center pb-2">
            <div className="w-16 h-16 rounded-full bg-success/10 flex items-center justify-center mx-auto mb-4">
              <CheckCircle className="h-8 w-8 text-success " />
            </div>
            <CardTitle className="text-2xl">{pageTitle}</CardTitle>
            <p className="text-muted-foreground mt-2">{pageDescription}</p>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Confirmation # */}
            {orderDetails?.confirmationNumber && (
              <div className="rounded-lg bg-success/10 border border-success/30 p-4 text-center">
                <p className="text-xs text-muted-foreground tracking-wide mb-1">
                  {CONFIRMATION_NUMBER_LABEL}
                </p>
                <p className="text-xl font-mono font-bold break-all text-success ">
                  {orderDetails.confirmationNumber}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Save this number for your records
                </p>
              </div>
            )}

            <PaymentReferenceDetail details={orderDetails} />

            {/* Order Summary */}
            {orderDetails?.totalAmountCents !== undefined && (
              <Alert className="bg-muted/50">
                <Receipt className="h-4 w-4" />
                <AlertDescription>
                  <div className="flex justify-between items-center">
                    <span>Order Total</span>
                    <span className="font-semibold">
                      {orderDetails.totalAmountCents
                        ? formatCurrency(orderDetails.totalAmountCents)
                        : '—'}
                    </span>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {isFullOverflowRefund && (
              <Alert className="bg-muted/50">
                <Receipt className="h-4 w-4" />
                <AlertDescription>
                  <div className="space-y-1">
                    <div className="flex justify-between items-center gap-3">
                      <span>Refund</span>
                      <span className="font-semibold">
                        {orderDetails?.refundAmount
                          ? formatCurrency(orderDetails.refundAmount)
                          : 'Processing'}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      {overflowRefundMessage({
                        refundCents: orderDetails?.refundAmount,
                        chargedCents: orderDetails?.totalAmountCents,
                        issued: orderDetails?.refundStatus === 'issued',
                      })}
                    </p>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {splitSummary && (confirmedEntryCount > 0 || waitlistEntries.length > 0) && (
              <Alert>
                <CheckCircle className="h-4 w-4" />
                <AlertDescription>
                  <span className="font-semibold">Entry Summary: </span>
                  <span>
                    Paid: {confirmedEntryCount} {confirmedEntryCount === 1 ? 'entry' : 'entries'}
                  </span>
                  <span>{' · '}</span>
                  <span>
                    Waitlisted: {waitlistEntries.length}{' '}
                    {waitlistEntries.length === 1 ? 'entry' : 'entries'}
                  </span>
                  {waitlistEntries.length > 0 && (
                    <>
                      <span>{'. Positions: '}</span>
                      {waitlistEntries.map((entry, index) => (
                        <span key={entry.id}>
                          {`${entry.className ?? ''} #${entry.position}`.trimStart()}
                          {index < waitlistEntries.length - 1 ? ', ' : '.'}
                        </span>
                      ))}
                    </>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {/* Show Info */}
            {orderDetails?.showName && (
              <div className="flex items-center gap-3 p-4 rounded-lg border">
                <Calendar className="h-5 w-5 text-muted-foreground" />
                <div>
                  <p className="text-sm text-muted-foreground">Entering</p>
                  <p className="font-medium">{orderDetails.showName}</p>
                </div>
              </div>
            )}

            <Separator />

            {/* Entry Details */}
            {entries.length > 0 && (
              <div>
                <h3 className="font-semibold mb-3 flex items-center gap-2">
                  <Dog className="h-4 w-4" />
                  Your Entries ({entries.length})
                </h3>
                <div className="space-y-2">
                  {entries.map(entry => (
                    <div
                      key={entry.id}
                      className="flex justify-between items-center p-3 rounded-lg bg-muted/30"
                    >
                      <div>
                        <p className="font-medium">{entry.dog_name}</p>
                        <p className="text-sm text-muted-foreground">
                          {entry.class_name}
                          {entry.class_level && ` - ${entry.class_level}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {entry.armband_number && (
                          <ArmbandBadge
                            armband={entry.armband_number}
                            srLabel
                            className="h-7 min-w-7 rounded-md"
                          />
                        )}
                        <CheckCircle className="h-4 w-4 text-green-600" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Separator />

            {/* Next Steps */}
            <div className="text-sm text-muted-foreground">
              <p className="font-medium text-foreground mb-2">What happens next?</p>
              <ul className="list-disc list-inside space-y-1">
                {!isWaitlistOnlySuccess && !isFullOverflowRefund && (
                  <li>You'll receive a confirmation email shortly</li>
                )}
                {isFullOverflowRefund && <li>No paid entries were created for this checkout.</li>}
                {isFullOverflowRefund && (
                  <li>
                    {orderDetails?.refundStatus === 'issued'
                      ? 'The entry-fee refund has been issued to your original payment method.'
                      : 'The entry-fee refund is being issued to your original payment method.'}
                  </li>
                )}
                {confirmedEntryCount > 0 && !isFullOverflowRefund && (
                  <li>Check in at the venue on the day of the show</li>
                )}
                {confirmedEntryCount > 0 &&
                !isFullOverflowRefund &&
                entries.length > 0 &&
                entries.every(e => e.armband_number) ? (
                  <li>Bring your armband number(s) shown above when you check in</li>
                ) : confirmedEntryCount > 0 && !isFullOverflowRefund ? (
                  <li>
                    Your armband number will be confirmed by the show secretary before show day
                  </li>
                ) : !isFullOverflowRefund ? (
                  <li>We&apos;ll notify you if a spot opens up from the waitlist.</li>
                ) : null}
              </ul>
            </div>
          </CardContent>

          <CardFooter className="flex-col gap-2">
            <Button className="w-full" onClick={() => navigate('/exhibitor/entries')}>
              View My Shows
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
            {orderDetails?.showId && (
              <Button
                variant="outline"
                className="w-full"
                onClick={() => navigate(`/shows/${orderDetails.showId}`)}
              >
                View Show Details
              </Button>
            )}
            <Button variant="ghost" className="w-full" onClick={() => navigate('/shows')}>
              Browse More Shows
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
