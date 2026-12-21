/**
 * Waitlist queue section for the My Shows page. Extracted from `index.tsx`
 * (task 4.7) to keep the page shell under the 500-line ratchet. MYK9-3294: an offered spot's
 * "Review price and pay" lives in Needs your attention (one payment button per page); the place
 * here keeps Decline and says where to pay. The clock, the deep-link focus and the checking
 * refetch live in `useWaitlistActions`, shared with that section.
 *
 * @module MyEntriesPage/modules/WaitListSection
 */

import React from 'react';
import { Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import {
  describeOfferTiming,
  getOfferDisplayState,
  isOfferPayableOnline,
  trialDayLabel,
  waitlistOfferTargetId,
} from './waitlistOfferState';

interface WaitListSectionProps {
  entries: WaitListEntry[];
  isLoading: boolean;
  actions: WaitlistActions;
}

type ConfirmKind = 'decline' | 'withdraw';
interface ConfirmTarget {
  kind: ConfirmKind;
  id: string;
}

function describeConfirm(kind: ConfirmKind, entry: WaitListEntry | null) {
  if (kind === 'decline') {
    return {
      title: 'Give up this spot?',
      description: `Your spot in ${entry?.className ?? 'this class'} will be offered to the next person on the waitlist. You cannot get it back.`,
      confirmLabel: 'Give up spot',
      cancelLabel: 'Keep my spot',
    };
  }
  return {
    title: 'Leave the waitlist?',
    description: `${entry?.dogName || 'Your dog'} will lose its place in line for ${entry?.className ?? 'this class'}. You cannot get that place back.`,
    confirmLabel: 'Leave waitlist',
    cancelLabel: 'Stay on the list',
  };
}

export const WaitListSection: React.FC<WaitListSectionProps> = ({
  entries,
  isLoading,
  actions,
}) => {
  const { now, decliningOfferId, declineError, declineErrorOfferId, focusedOfferId } = actions;
  // Declining or leaving gives the place away at once and cannot be undone, so
  // the tap only opens a question. `confirmTarget` outlives `confirmOpen` so the
  // copy stays put while the dialog fades out.
  const [confirmTarget, setConfirmTarget] = React.useState<ConfirmTarget | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const askToConfirm = (kind: ConfirmKind, id: string) => {
    setConfirmTarget({ kind, id });
    setConfirmOpen(true);
  };
  const confirmEntry = entries.find(entry => entry.id === confirmTarget?.id) ?? null;
  const confirmCopy = confirmTarget ? describeConfirm(confirmTarget.kind, confirmEntry) : null;
  // No container/width wrapper of its own: the section now sits INSIDE the page
  // stack (it used to hang off the bottom of the page below the container), so
  // owning its own gutters here would double the page's padding and nest a
  // max-width inside a max-width.
  // A neutral card, not an amber one. Two reasons, one measured and one from
  // the design system. Measured: `text-muted-foreground` on a `bg-warning/10`
  // fill reaches only 3.70:1 in dark mode against a 4.5:1 floor — the 10% tint
  // lifts the surface just enough to break a token that passes everywhere else.
  // On a plain card the same text clears AA. Design: amber means caution, and a
  // waitlist position is not a problem — it is a normal queue state. Tinting
  // the whole container amber spent a status colour on chrome, then rendered a
  // green "Spot offered" badge inside it, which is what DESIGN.md's "The Status
  // Is Sacred" rule forbids. The time-sensitive signal now lives on the title
  // and the position chip, where it actually means something.
  return (
    <Card className="border border-border bg-card">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base font-semibold text-warning ">
          <Users className="h-4 w-4" />
          My Waitlist Positions
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2].map(i => (
              <div key={i} className="h-14 bg-muted rounded-lg animate-pulse" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active waitlist positions.</p>
        ) : (
          <div className="space-y-3">
            {entries.map(entry => {
              const displayState = getOfferDisplayState(entry, now);
              const payable = isOfferPayableOnline(entry, now);
              const isDecliningOffer = decliningOfferId === entry.id;
              // An open or checking offer is listed in Needs your attention, which takes the
              // `?waitlistOffer=` landing id; the place here keeps it only for other states.
              const listedAbove = displayState === 'offered' || displayState === 'checking';
              const isFocused = !listedAbove && entry.id === focusedOfferId;
              const hasDeclineError = declineErrorOfferId === entry.id && !!declineError;

              return (
                <section
                  key={entry.id}
                  id={listedAbove ? undefined : waitlistOfferTargetId(entry.id)}
                  data-waitlist-place={entry.id}
                  role="region"
                  aria-label={`Waitlist offer for ${entry.dogName}`}
                  tabIndex={-1}
                  className={`rounded-lg border bg-background px-4 py-3 outline-none transition-colors focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background ${
                    isFocused
                      ? 'border-primary ring-2 ring-ring ring-offset-2 ring-offset-background'
                      : 'border-border'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-warning/10 text-sm font-semibold text-warning">
                        #{entry.position}
                      </div>
                      <div className="min-w-0">
                        {/* MYK9-3179 (C4): dog, class, show and day wrap in full, never clipped. */}
                        <p className="break-words text-sm font-medium">{entry.dogName}</p>
                        <p className="break-words text-sm text-muted-foreground">
                          {entry.className}
                        </p>
                        <p className="break-words text-sm text-muted-foreground">
                          {entry.showName}
                          {trialDayLabel(entry) && (
                            <>
                              {' '}
                              <span aria-hidden="true">·</span> {trialDayLabel(entry)}
                            </>
                          )}
                        </p>
                        {displayState === 'offered' && (
                          <p className="mt-1 text-sm font-medium text-success">
                            {describeOfferTiming(entry)}
                          </p>
                        )}
                        {payable && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            Review price and pay is under Needs your attention, at the top of this
                            page.
                          </p>
                        )}
                        {displayState === 'checking' && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            Checking whether this offer is still available.
                          </p>
                        )}
                        {displayState === 'expired' && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            This offer has expired.
                          </p>
                        )}
                        {displayState === 'declined' && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            You declined this spot.
                          </p>
                        )}
                        {displayState === 'withdrawn' && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            The club withdrew this offer. Contact the show secretary with questions.
                          </p>
                        )}
                        {displayState === 'reconciled' && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            Payment is being confirmed. Refresh My Entries shortly.
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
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
                      {payable ? (
                        <button
                          onClick={() => askToConfirm('decline', entry.id)}
                          disabled={
                            isDecliningOffer || actions.payingEntryId === entry.promotedEntryId
                          }
                          className="inline-flex min-h-[44px] items-center justify-center rounded px-3 text-sm text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
                        >
                          {isDecliningOffer ? 'Declining…' : 'Decline'}
                        </button>
                      ) : displayState === 'waiting' ? (
                        <button
                          onClick={() => askToConfirm('withdraw', entry.id)}
                          disabled={actions.isWithdrawing}
                          className="inline-flex min-h-[44px] items-center rounded px-2 text-xs text-muted-foreground transition-colors duration-150 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
                        >
                          Leave waitlist
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {displayState === 'offered' && hasDeclineError && (
                    <p className="mt-3 text-sm text-muted-foreground" role="status">
                      We could not decline this spot. Please try again.
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={confirmCopy?.title ?? ''}
        description={confirmCopy?.description}
        confirmLabel={confirmCopy?.confirmLabel ?? ''}
        cancelLabel={confirmCopy?.cancelLabel ?? 'Cancel'}
        destructive
        onConfirm={() => {
          if (confirmTarget && confirmEntry) {
            if (confirmTarget.kind === 'decline') actions.onDecline(confirmEntry.id);
            else actions.onWithdraw(confirmEntry.id);
          }
          setConfirmOpen(false);
        }}
      />
    </Card>
  );
};

export default WaitListSection;
