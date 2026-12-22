/**
 * The offline-honest receipt: everything the replicated card knows, and no
 * claim about what Stripe charged.
 *
 * Split out of `MyEntriesDialogs.tsx` so that file stays under the 500-line
 * limit once the orders list stage lands (design D9/D10); the component itself
 * is unchanged apart from the optional `onBack` the list stage needs.
 *
 * @module MyEntriesPage/modules/CardDerivedReceipt
 */

import React from 'react';
import { EntryReceipt } from '@/components/entries/EntryReceipt';
import { PaymentStatus } from '@/types/show-registration-types';
import type { MyEntry, ReceiptDialogState } from './my-entries-types';
import { orderOwesMoney } from './orderReceiptMoney';
import { settledOrderFacts, unpaidWaitlistedIds } from './settledMoneyWord';

/**
 * A receipt built from the replicated card alone. This is the document that
 * cash, check and secretary-recorded registrations have always printed, and
 * the one that still works with no signal on an offline-first surface. It
 * states entry fees and makes no claim about what Stripe charged.
 */
export interface CardDerivedReceiptProps {
  dialog: ReceiptDialogState;
  entry: MyEntry;
  user: { email?: string; user_metadata?: Record<string, string> } | null;
  onClose: () => void;
  /** Returns to the orders list stage; absent unless the exhibitor came via it. */
  onBack?: (() => void) | undefined;
  notice?: string;
  onRetry?: () => void;
}

export const CardDerivedReceipt: React.FC<CardDerivedReceiptProps> = ({
  dialog,
  entry,
  user,
  onClose,
  onBack,
  notice,
  onRetry,
}) => {
  const isPaid =
    entry.paymentStatus === PaymentStatus.PAID_ONLINE ||
    entry.paymentStatus === PaymentStatus.PAID_BY_CHECK ||
    entry.paymentStatus === PaymentStatus.PAID_BY_CASH;
  // MYK9-3325: a class waiting on the waitlist with nothing paid owes nothing
  // yet, so its fee stays out of the total. When nothing is owed, the badge
  // prints the show header's own words (`settledOrderFacts`), never "Pending".
  const nothingDueIds = unpaidWaitlistedIds([entry]);
  const owes = orderOwesMoney(entry);
  const paymentStatus = owes
    ? isPaid
      ? 'Paid'
      : 'Pending'
    : settledOrderFacts([entry]).join(' · ');
  const paymentTone = owes && !isPaid ? 'pending' : 'paid';
  const exhibitorName = user?.user_metadata?.full_name || user?.email?.split('@')[0];
  const exhibitorEmail = user?.email;

  return (
    <EntryReceipt
      open={dialog.open}
      onOpenChange={open => !open && onClose()}
      entry={{
        id: entry.id,
        // MYK9-631 AC4: no minted stand-in. An order with no confirmation
        // number simply has none, and the receipt omits the block rather than
        // printing 8 hex characters of a UUID as if they meant something.
        ...(entry.confirmationNumber !== undefined && {
          confirmationNumber: entry.confirmationNumber,
        }),
        // MYK9-659: no `reference` on this path at all. The ORDER's reference
        // IS its confirmation number above — `enrollments.confirmation_number`
        // is NOT NULL and `submit_show_entries` always links an enrollment, so
        // every order the app creates has one, and migration 20260918193700
        // replicates it so the offline receipt prints the same string as the
        // online one. `entry.registrationId` used to stand in here; it is the
        // enrollment's UUID, which is not a reference anyone can quote and
        // differed from what the same order showed online. An order whose
        // confirmation number has not replicated yet prints nothing, which is
        // the behaviour MYK9-631 Q7 pinned.
        showName: entry.showName,
        showDate: entry.showDate,
        location: entry.location,
        dogName: entry.dogName,
        classes: entry.classes.map(c => ({
          id: c.id,
          name: c.name,
          number: c.number,
          fee: c.fee,
          status: c.status,
          ...(nothingDueIds.has(c.id) && { nothingDue: true }),
          ...(c.jumpHeight !== undefined && { jumpHeight: c.jumpHeight }),
          ...(c.runOrder !== undefined && { runOrder: c.runOrder }),
        })),
        totalFee: entry.totalFee,
        submittedAt: entry.submittedAt,
        paymentStatus,
        paymentTone,
      }}
      {...(onBack && { onBack })}
      {...(notice && { notice })}
      {...(onRetry && { onRetry })}
      {...(exhibitorName && { exhibitorName })}
      {...(exhibitorEmail && { exhibitorEmail })}
    />
  );
};
