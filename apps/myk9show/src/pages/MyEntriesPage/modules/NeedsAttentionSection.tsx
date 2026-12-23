/**
 * "Needs your attention" on My Shows (MYK9-3294): the one place an exhibitor pays a balance or
 * an offered wait-list spot. Offers come first, soonest claim-by first, because they lapse;
 * balances follow, soonest show first. Renders nothing when nothing is owed or money could not
 * be confirmed; it never shows an all-clear, because an empty list is not proof (the read may
 * still be settling).
 *
 * @module MyEntriesPage/modules/NeedsAttentionSection
 */

import { Link } from 'react-router-dom';
import { CreditCard } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import { cn } from '@/lib/utils';
import type { UserEntriesSource } from '@/services/database/entries/userEntriesRead';
import type { WaitListEntry } from '@/types/waitlist-types';
import { AttentionOfferItem } from './AttentionOfferItem';
import { attentionOffers } from './waitlistOfferState';
import type { MyEntry } from './my-entries-types';
import { formatDogNamesPossessive, formatShowHeaderDateRange } from './myShowHeaderFormat';
import { buildAttentionPayments, type AttentionPayment } from './needsAttention';
import type { WaitlistActions } from './useWaitlistActions';

interface NeedsAttentionSectionProps {
  /** Every order the exhibitor has, never the filtered list. */
  orders: MyEntry[];
  now: Date;
  source: UserEntriesSource;
  /** The exhibitor's wait-list places; offers among them are listed here with their pay button. */
  waitlistEntries?: readonly WaitListEntry[];
  waitlistActions?: WaitlistActions;
}

function PaymentItem({ item, first }: { item: AttentionPayment; first: boolean }) {
  const dates = formatShowHeaderDateRange(item.showDate, item.showEndDate);
  const many = item.dueDogNames.length > 1;
  return (
    <li
      data-testid="attention-payment"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30',
        first ? 'bg-warning/10 p-4' : 'bg-card px-4 py-3'
      )}
    >
      <div className="min-w-0">
        <p className="font-semibold text-foreground">
          {formatDogNamesPossessive(item.dueDogNames)} {many ? 'entries are' : 'entry is'} waiting
          on payment
        </p>
        <p className="text-sm text-muted-foreground">
          {item.showName}
          {dates ? ` · ${dates}` : ''}
        </p>
        <p className="text-sm text-foreground">
          {formatPaymentCents(item.amountCents, 'USD')} in entry fees due. Plus an online service
          fee, shown at payment.
        </p>
      </div>
      {item.paymentHref ? (
        // MYK9-3294: wraps instead of pushing the page sideways at 320 px with 150% text.
        <Button
          asChild
          variant={first ? 'default' : 'outline'}
          className="h-auto min-h-[44px] max-w-full whitespace-normal py-2 [overflow-wrap:anywhere]"
        >
          {/* MYK9-2734: the button names no figure; checkout adds the service fee. */}
          <Link to={item.paymentHref} aria-label={`Finish paying for ${item.showName}`}>
            <CreditCard className="mr-1.5 h-5 w-5" aria-hidden="true" />
            Finish paying
          </Link>
        </Button>
      ) : (
        // INTENT: an exhibitor who owes money must never face a dead end. An empty showId is the
        // replication window and WILL resolve; anything else needs the secretary.
        <Button
          disabled
          variant="outline"
          className="h-auto min-h-[44px] max-w-full whitespace-normal py-2 [overflow-wrap:anywhere]"
        >
          <CreditCard className="mr-1.5 h-5 w-5" aria-hidden="true" />
          {item.showId ? 'Contact the show secretary to pay' : 'Payment options loading…'}
        </Button>
      )}
    </li>
  );
}

export function NeedsAttentionSection({
  orders,
  now,
  source,
  waitlistEntries = [],
  waitlistActions,
}: NeedsAttentionSectionProps) {
  const items = buildAttentionPayments(orders, now, source);
  const offers = waitlistActions ? attentionOffers(waitlistEntries, waitlistActions.now) : [];
  if (items.length === 0 && offers.length === 0) return null;
  return (
    <section
      aria-labelledby="needs-attention-heading"
      data-testid="needs-attention"
      className="space-y-3"
    >
      <h2 id="needs-attention-heading" className="text-lg font-semibold text-foreground">
        Needs your attention
      </h2>
      <ul className="space-y-2">
        {waitlistActions &&
          offers.map((entry, index) => (
            <AttentionOfferItem
              key={entry.id}
              entry={entry}
              actions={waitlistActions}
              first={index === 0}
            />
          ))}
        {items.map((item, index) => (
          <PaymentItem key={item.key} item={item} first={offers.length === 0 && index === 0} />
        ))}
      </ul>
    </section>
  );
}
