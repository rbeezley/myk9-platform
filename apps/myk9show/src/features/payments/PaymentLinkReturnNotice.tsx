/**
 * MYK9-3509: the message a payer sees on the show page after paying (or leaving) a payment link.
 * The page under it is unchanged; this only says what happened to the payment.
 */

import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle, Info, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { formatCents } from '@/lib/format/cents';
import { CONFIRMATION_NUMBER_LABEL } from '@/features/registration/confirmationNumberDisplay';
import { checkCheckoutSession, pollCheckoutSession } from './checkoutVerification';
import {
  PAYMENT_LINK_RETURN_PARAM,
  PAYMENT_LINK_SESSION_PARAM,
  type PaymentLinkNotice,
  type PaymentLinkReturnOutcome,
  paymentLinkNoticeFor,
  readPaymentLinkReturn,
  unverifiedPaymentLinkNotice,
} from './paymentLinkReturn';

export function PaymentLinkReturnNotice({
  showId,
  showName,
}: {
  showId: string;
  showName: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkReturn = readPaymentLinkReturn(searchParams);
  if (!linkReturn) return null;

  const dismiss = () =>
    setSearchParams(
      previous => {
        const next = new URLSearchParams(previous);
        next.delete(PAYMENT_LINK_RETURN_PARAM);
        next.delete(PAYMENT_LINK_SESSION_PARAM);
        return next;
      },
      { replace: true }
    );

  return (
    <VerifiedNotice
      outcome={linkReturn.outcome}
      sessionId={linkReturn.sessionId}
      showId={showId}
      showName={showName}
      onDismiss={dismiss}
    />
  );
}

function usePaymentLinkNotice(
  outcome: PaymentLinkReturnOutcome,
  sessionId: string | null,
  showId: string
): PaymentLinkNotice {
  const { user, loading: authLoading } = useAuthContext();
  const userId = user?.id ?? null;
  const canVerify = !authLoading && userId !== null && sessionId !== null;
  // The answer is kept with the lookup it answers, so a new session or account never shows the
  // previous one's verdict.
  const lookupKey = canVerify ? `${userId}:${outcome}:${sessionId}:${showId}` : null;
  const [answer, setAnswer] = useState<{ key: string; notice: PaymentLinkNotice } | null>(null);

  useEffect(() => {
    if (!lookupKey || !sessionId) return;
    const controller = new AbortController();
    // Right after paying the order may not be written yet, so a success return polls; a cancel
    // return usually has no order at all, so one look is enough.
    const lookup =
      outcome === 'success'
        ? pollCheckoutSession(sessionId, controller.signal)
        : checkCheckoutSession(sessionId);
    void lookup.then(result => {
      if (controller.signal.aborted || !result) return;
      setAnswer({ key: lookupKey, notice: paymentLinkNoticeFor(outcome, result, showId) });
    });
    return () => controller.abort();
  }, [lookupKey, outcome, sessionId, showId]);

  if (authLoading) return { kind: 'checking' };
  if (!lookupKey) return unverifiedPaymentLinkNotice(outcome);
  // INTENT: MYK9-509: no verdict before the answer is in. A cancel address can be reached after
  // paying, so "nothing was charged" waits for the order lookup like "received" does.
  return answer?.key === lookupKey ? answer.notice : { kind: 'checking' };
}

interface NoticeCopy {
  title: string;
  body: string;
  done: boolean;
}

function noticeCopy(notice: PaymentLinkNotice, showName: string): NoticeCopy {
  switch (notice.kind) {
    case 'checking':
      return {
        title: 'Checking your payment',
        body: `One moment while we confirm your payment for ${showName}.`,
        done: false,
      };
    case 'paid':
      return {
        title: 'Payment received',
        body:
          notice.amountCents != null
            ? `We received your payment of ${formatCents(notice.amountCents)} for ${showName}.`
            : `We received your payment for ${showName}.`,
        done: true,
      };
    case 'processing':
      return {
        title: 'Your payment is processing',
        body: `Stripe is still confirming your payment for ${showName}. It will show in My Payments when it is done.`,
        done: false,
      };
    case 'refunding':
      return {
        title: 'Your payment is being refunded',
        body: `Your payment for ${showName} is being refunded. It will show in My Payments when it is done.`,
        done: false,
      };
    case 'refunded':
      return {
        title: 'Your payment was refunded',
        body: `Your payment for ${showName} was refunded.`,
        done: false,
      };
    case 'notCharged':
      return {
        title: 'Payment not completed',
        body: `Your payment for ${showName} did not go through, so nothing was charged. To pay, open the payment link again, or ask the show secretary for a new one.`,
        done: false,
      };
    case 'returnedUnverified':
      return {
        title: 'Back from the payment page',
        body: `We can't confirm your payment for ${showName} here. Sign in as the exhibitor to see it in My Payments, or ask the show secretary.`,
        done: false,
      };
    case 'leftUnverified':
      return {
        title: 'Payment not finished on this visit',
        body: `You came back from the payment page for ${showName} without finishing. If you already paid, do not pay again: sign in to check My Payments, or ask the show secretary.`,
        done: false,
      };
  }
}

function VerifiedNotice({
  outcome,
  sessionId,
  showId,
  showName,
  onDismiss,
}: {
  outcome: PaymentLinkReturnOutcome;
  sessionId: string | null;
  showId: string;
  showName: string;
  onDismiss: () => void;
}) {
  const notice = usePaymentLinkNotice(outcome, sessionId, showId);
  const copy = noticeCopy(notice, showName);
  const Icon = notice.kind === 'checking' ? Loader2 : copy.done ? CheckCircle : Info;

  return (
    <div
      role="status"
      data-testid="payment-link-return-notice"
      className="mx-auto my-4 flex w-full max-w-3xl items-start gap-3 rounded-xl border bg-muted/30 p-4"
    >
      <Icon
        aria-hidden="true"
        className={`mt-0.5 h-5 w-5 shrink-0 ${notice.kind === 'checking' ? 'animate-spin text-muted-foreground' : copy.done ? 'text-success' : 'text-muted-foreground'}`}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="font-semibold">{copy.title}</h2>
        <p className="text-sm text-muted-foreground">{copy.body}</p>
        {notice.kind === 'paid' && notice.confirmationNumber && (
          <p className="text-sm">
            {CONFIRMATION_NUMBER_LABEL}:{' '}
            <span className="font-mono">{notice.confirmationNumber}</span>
          </p>
        )}
        {(notice.kind === 'paid' ||
          notice.kind === 'processing' ||
          notice.kind === 'refunding') && (
          <Link to="/exhibitor/payments" className="inline-block text-sm font-medium underline">
            See it in My Payments
          </Link>
        )}
      </div>
      {notice.kind !== 'checking' && (
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0"
          aria-label="Dismiss payment message"
          onClick={onDismiss}
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
