/**
 * One wait-list offer in "Needs your attention" (MYK9-3294): the one place an exhibitor reviews the
 * price and pays for an offered spot (owner decision, 2026-12-20: one payment button, here). The
 * place itself, further down the page, keeps Decline and points here.
 *
 * @module MyEntriesPage/modules/AttentionOfferItem
 */

import { CreditCard } from 'lucide-react';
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
}: {
  entry: WaitListEntry;
  actions: WaitlistActions;
  first: boolean;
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
  const day = trialDayLabel(entry);
  const focused = actions.focusedOfferId === entry.id;
  return (
    <li
      id={waitlistOfferTargetId(entry.id)}
      tabIndex={-1}
      data-testid="attention-offer"
      aria-label={`Waitlist offer for ${entry.dogName}`}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-lg border outline-none',
        'focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background',
        first ? 'border-success/40 bg-success/10 p-4' : 'border-border bg-card px-4 py-3',
        focused && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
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
      </div>
      {payable && entry.promotedEntryId && (
        <Button
          variant={first ? 'default' : 'outline'}
          className="min-h-[44px] shrink-0"
          disabled={isPaying || isDeclining}
          onClick={() => actions.onStartPayment(entry.promotedEntryId!, entry.id)}
          aria-label={`${payLabel} for ${entry.dogName}, ${entry.className}`}
        >
          <CreditCard className="mr-1.5 h-5 w-5" aria-hidden="true" />
          {payLabel}
        </Button>
      )}
    </li>
  );
}
