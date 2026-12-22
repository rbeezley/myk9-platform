/**
 * One wait-list offer in "Needs your attention" (MYK9-3294): the one place an exhibitor acts on an
 * offered spot. Review price and pay (owner decision, 2026-12-20: one payment button, here) and
 * Decline sit side by side, as in the approved mockup. The place further down the page only points
 * here. Decline asks first, because it gives the spot away at once and cannot be undone; if it
 * fails, the line saying so carries `data-waitlist-place`, so the Decline landing in
 * `useWaitlistActions` brings the person back to it.
 *
 * @module MyEntriesPage/modules/AttentionOfferItem
 */

import React from 'react';
import { CreditCard } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { WAITLIST_CARD_PAUSED_MESSAGE } from '@/features/payments/cardPausedCopy';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import {
  describeOfferTiming,
  getOfferDisplayState,
  isOfferPayableOnline,
  trialDayLabel,
  waitlistOfferTargetId,
} from './waitlistOfferState';

export function AttentionOfferItem({
  entry,
  actions,
  first,
  payHref,
}: {
  entry: WaitListEntry;
  actions: WaitlistActions;
  first: boolean;
  /** Away from My Shows: the pay button is a link to it, so payment stays in one place. */
  payHref?: string | undefined;
}) {
  const state = getOfferDisplayState(entry, actions.now);
  const payable = isOfferPayableOnline(entry, actions.now);
  const isPaying = payable && actions.payingEntryId === entry.promotedEntryId;
  const isDeclining = actions.decliningOfferId === entry.id;
  const hasPaymentError =
    entry.joinedVia !== 'mail_in' &&
    actions.paymentErrorOfferId === entry.id &&
    Boolean(actions.paymentError);
  // MYK9-2166: retrying cannot fix a club whose payouts are off, so a paused offer gets the
  // paused sentence and keeps the plain button label.
  const cardPaused = hasPaymentError && actions.paymentError === WAITLIST_CARD_PAUSED_MESSAGE;
  // The visible label and the spoken name come from one value, so they never disagree.
  const payLabel = isPaying
    ? 'Starting payment…'
    : hasPaymentError && !cardPaused
      ? 'Try payment again'
      : 'Review price and pay';
  const hasDeclineError = actions.declineErrorOfferId === entry.id && Boolean(actions.declineError);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const day = trialDayLabel(entry);
  return (
    <li
      id={waitlistOfferTargetId(entry.id)}
      tabIndex={-1}
      data-testid="attention-offer"
      aria-label={`Waitlist offer for ${entry.dogName}`}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-lg border outline-none',
        'focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background',
        first ? 'border-success/40 bg-success/10 p-4' : 'border-border bg-card px-4 py-3'
      )}
    >
      <div className="min-w-0">
        <p className="break-words font-semibold text-foreground">
          Spot offered: {entry.dogName} in {entry.className}
        </p>
        <p className="break-words text-sm text-muted-foreground">
          {entry.showName}
          {day ? ` · ${day}` : ''}
        </p>
        {state === 'offered' ? (
          <p className="text-sm text-foreground">{describeOfferTiming(entry)}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Checking whether this offer is still available.
          </p>
        )}
        {payable && (
          <p className="text-sm text-muted-foreground">
            You will see the total, with any online fees, before you pay.
          </p>
        )}
        {state === 'offered' && hasPaymentError && (
          <p className="text-sm text-muted-foreground" role="status">
            {cardPaused
              ? WAITLIST_CARD_PAUSED_MESSAGE
              : 'Your spot is still held. Please try payment again.'}
          </p>
        )}
        {state === 'offered' && hasDeclineError && (
          <p
            role="status"
            tabIndex={-1}
            data-waitlist-place={entry.id}
            className="rounded text-sm text-muted-foreground outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
          >
            We could not decline this spot. Please try again.
          </p>
        )}
      </div>
      {payable && entry.promotedEntryId && (
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          {payHref ? (
            <Button asChild variant={first ? 'default' : 'outline'} className="min-h-[44px]">
              <Link
                to={payHref}
                aria-label={`Review price and pay for ${entry.dogName}, ${entry.className}`}
              >
                <CreditCard className="mr-1.5 h-5 w-5" aria-hidden="true" />
                Review price and pay
              </Link>
            </Button>
          ) : (
            <Button
              variant={first ? 'default' : 'outline'}
              className="min-h-[44px]"
              disabled={isPaying || isDeclining}
              onClick={() => actions.onStartPayment(entry.promotedEntryId!, entry.id)}
              aria-label={`${payLabel} for ${entry.dogName}, ${entry.className}`}
            >
              <CreditCard className="mr-1.5 h-5 w-5" aria-hidden="true" />
              {payLabel}
            </Button>
          )}
          {/* Only an online offer: a mail-in spot is held by the club, and the exhibitor talks to
            the secretary to give it up. Never while its payment is starting. */}
          <Button
            variant="ghost"
            className="min-h-[44px] text-muted-foreground hover:text-destructive"
            disabled={isPaying || isDeclining}
            onClick={() => setConfirmOpen(true)}
            aria-label={`${isDeclining ? 'Declining' : 'Decline'} the spot for ${entry.dogName}, ${entry.className}`}
          >
            {isDeclining ? 'Declining…' : 'Decline'}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Give up this spot?"
        description={`Your spot in ${entry.className} will be offered to the next person on the waitlist. You cannot get it back.`}
        confirmLabel="Give up spot"
        cancelLabel="Keep my spot"
        destructive
        onConfirm={() => {
          actions.onDecline(entry.id);
          setConfirmOpen(false);
        }}
      />
    </li>
  );
}
