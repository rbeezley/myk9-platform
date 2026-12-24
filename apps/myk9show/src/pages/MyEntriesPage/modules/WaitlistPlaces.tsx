/**
 * A show's wait-list places, inside its row on My Shows (MYK9-3433 step 5). Each place says the
 * dog, its place in line and the class, and keeps Leave the waitlist beside it. An offered spot's
 * "Review price and pay" and Decline stay in Needs your attention (MYK9-3294); the place says so.
 * The clock, the deep-link landing and the checking refetch live in `useWaitlistActions`.
 *
 * Replaces the separate "My Waitlist Positions" section: a place now sits with the show it is for.
 *
 * @module MyEntriesPage/modules/WaitlistPlaces
 */

import React from 'react';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import {
  describeOfferTiming,
  getOfferDisplayState,
  isOfferPayableOnline,
  trialDayLabel,
  waitlistOfferTargetId,
  type OfferDisplayState,
} from './waitlistOfferState';

interface WaitlistPlacesProps {
  places: readonly WaitListEntry[];
  actions: WaitlistActions;
}

/** The plain line under a place for every state but an open offer's own timing. */
const STATE_NOTE: Partial<Record<OfferDisplayState, string>> = {
  checking: 'Checking whether this offer is still available.',
  expired: 'This offer has expired.',
  declined: 'You declined this spot.',
  withdrawn: 'The club withdrew this offer. Contact the show secretary with questions.',
  reconciled: 'Payment is being confirmed. Refresh My Shows shortly.',
};

export function WaitlistPlaces({ places, actions }: WaitlistPlacesProps) {
  const { now } = actions;
  // Leaving gives the place away at once and cannot be undone, so the tap only opens a question.
  // `confirmTargetId` outlives `confirmOpen` so the copy stays put while the dialog fades out.
  const [confirmTargetId, setConfirmTargetId] = React.useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const confirmEntry = places.find(place => place.id === confirmTargetId) ?? null;

  if (places.length === 0) return null;

  return (
    <div className="space-y-2" data-testid="waitlist-places">
      {places.map(entry => {
        const displayState = getOfferDisplayState(entry, now);
        const payable = isOfferPayableOnline(entry, now);
        // An open or checking offer is listed in Needs your attention, which takes the
        // `?waitlistOffer=` landing id; the place keeps it only for other states.
        const listedAbove = displayState === 'offered' || displayState === 'checking';
        const day = trialDayLabel(entry);
        const note = STATE_NOTE[displayState];

        return (
          <section
            key={entry.id}
            id={listedAbove ? undefined : waitlistOfferTargetId(entry.id)}
            data-waitlist-place={entry.id}
            role="region"
            aria-label={`Waitlist offer for ${entry.dogName}`}
            tabIndex={-1}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-muted/60 px-3 py-2 outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
          >
            {/* MYK9-3179 (C4): dog, class and day wrap in full, never clipped. */}
            <div className="min-w-0 flex-1 text-base">
              <p className="break-words">
                <strong className="font-semibold">{entry.dogName}</strong>
                {displayState === 'waiting'
                  ? `: #${entry.position} on the waitlist for ${entry.className}`
                  : `: ${entry.className}`}
              </p>
              {day && <p className="break-words text-sm text-muted-foreground">{day}</p>}
              {displayState === 'offered' && (
                <p className="mt-1 text-sm font-medium text-success">
                  {describeOfferTiming(entry)}
                </p>
              )}
              {payable && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Review price and pay, or decline, under Needs your attention near the top of this
                  page.
                </p>
              )}
              {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
            </div>
            {displayState === 'offered' && (
              <Badge variant="outline" className="border-success/50 text-success text-xs">
                Spot offered
              </Badge>
            )}
            {displayState === 'checking' && (
              <Badge variant="outline" className="text-xs">
                Checking offer
              </Badge>
            )}
            {displayState === 'waiting' && (
              <button
                type="button"
                onClick={() => {
                  setConfirmTargetId(entry.id);
                  setConfirmOpen(true);
                }}
                disabled={actions.isWithdrawing}
                aria-label={`Leave the waitlist for ${entry.dogName}, ${entry.className}`}
                className="inline-flex min-h-[44px] items-center rounded px-2 text-sm text-muted-foreground transition-colors duration-150 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
              >
                Leave the waitlist
              </button>
            )}
          </section>
        );
      })}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={confirmTargetId ? 'Leave the waitlist?' : ''}
        description={
          confirmTargetId
            ? `${confirmEntry?.dogName || 'Your dog'} will lose its place in line for ${confirmEntry?.className ?? 'this class'}. You cannot get that place back.`
            : undefined
        }
        confirmLabel={confirmTargetId ? 'Leave waitlist' : ''}
        cancelLabel="Stay on the list"
        destructive
        onConfirm={() => {
          if (confirmEntry) actions.onWithdraw(confirmEntry.id);
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
