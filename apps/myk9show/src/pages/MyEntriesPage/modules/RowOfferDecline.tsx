/**
 * "Decline this spot" for an offered wait-list spot shown as a class row in its show card
 * (MYK9-3294, plan phase 2). The menu item lives in the row's Options menu; this file holds the
 * question it opens (declining gives the spot away at once and cannot be undone) and the line the
 * row shows if declining fails. The failure line carries `data-waitlist-place`, so the Decline
 * landing in `useWaitlistActions` brings the person back to it.
 *
 * @module MyEntriesPage/modules/RowOfferDecline
 */

import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';

export function RowOfferDeclineDialog({
  offer,
  actions,
  open,
  onOpenChange,
}: {
  offer: WaitListEntry;
  actions: WaitlistActions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Give up this spot?"
      description={`Your spot in ${offer.className} will be offered to the next person on the waitlist. You cannot get it back.`}
      confirmLabel="Give up spot"
      cancelLabel="Keep my spot"
      destructive
      onConfirm={() => {
        actions.onDecline(offer.id);
        onOpenChange(false);
      }}
    />
  );
}

export function RowOfferDeclineError({
  offer,
  actions,
}: {
  offer: WaitListEntry;
  actions: WaitlistActions;
}) {
  if (actions.declineErrorOfferId !== offer.id || !actions.declineError) return null;
  return (
    <p
      role="status"
      tabIndex={-1}
      data-waitlist-place={offer.id}
      className="rounded text-sm text-muted-foreground outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
    >
      We could not decline this spot. Please try again.
    </p>
  );
}
