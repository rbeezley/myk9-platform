/**
 * The Waitlist tab's Offered group (MYK9-1001): every open offer in scope, so a
 * secretary can track an offer and take it back without leaving the tab. An
 * offered row is waiting for payment by definition; a payment resolves it to
 * accepted and it leaves this list.
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dog, Receipt, Send, Undo2 } from 'lucide-react';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { DataTable, type ColumnDef } from '@/components/ui/data-table';
import { formatOfferDeadline } from '@/lib/format/offerDeadline';
import { waitlistDogName } from './spotEntry';
import { formatTrialLabel } from './trialLabel';
import type { ActionDialogState, WaitlistOffer } from './types';

interface OfferedWaitlistTableProps {
  showId: string;
  offers: WaitlistOffer[];
  onSetActionDialog: (state: ActionDialogState) => void;
  /** Withdraw is online only, like Offer Spot and Remove (MYK9-1005). */
  offline?: boolean;
  now?: Date;
}

/** Where the offer stands, in the secretary's words. */
function describeOfferPayment(offer: WaitlistOffer, now: Date): string {
  if (offer.promoted_entry_paid) return 'Paid, being confirmed';
  // The expiry job never closes a mail-in offer: it stays held until the secretary resolves it.
  if (offer.joined_via === 'mail_in') {
    return 'Waiting for mailed payment. Held until you record it or withdraw the offer.';
  }
  const deadline = offer.offer_expires_at ? Date.parse(offer.offer_expires_at) : Number.NaN;
  if (Number.isFinite(deadline) && deadline <= now.getTime()) return 'Not paid in time, closing';
  return 'Waiting for payment';
}

function buildColumns(
  showId: string,
  now: Date,
  offline: boolean,
  onWithdraw: (offer: WaitlistOffer) => void
): ColumnDef<WaitlistOffer, unknown>[] {
  return [
    {
      id: 'dog',
      header: 'Dog',
      accessorFn: row => row.dog?.call_name ?? row.dog?.name ?? '',
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Dog className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="font-medium">{waitlistDogName(row.original)}</span>
        </div>
      ),
    },
    {
      id: 'class',
      header: 'Class',
      accessorFn: row => row.class?.name ?? '',
      // The trial too: a dog offered the same class in two trials would read as two equal rows.
      cell: ({ row }) => {
        const trial = formatTrialLabel({
          name: row.original.trial_name,
          date: row.original.trial_date,
        });
        return (
          <div>
            <span>{row.original.class?.name}</span>
            {trial && <p className="text-xs text-muted-foreground">{trial}</p>}
          </div>
        );
      },
    },
    {
      id: 'offered',
      header: 'Offered',
      accessorFn: row => row.offered_at ?? '',
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {formatOfferDeadline(row.original.offered_at, row.original.trial_timezone) ?? 'Unknown'}
        </span>
      ),
    },
    {
      id: 'expires',
      header: 'Payment timing',
      accessorFn: row => (row.joined_via === 'mail_in' ? '' : (row.offer_expires_at ?? '')),
      cell: ({ row }) => (
        <span className="text-sm">
          {row.original.joined_via === 'mail_in'
            ? 'No automatic deadline'
            : `Pay by ${formatOfferDeadline(row.original.offer_expires_at, row.original.trial_timezone) ?? 'Unknown'}`}
        </span>
      ),
    },
    {
      id: 'payment',
      header: 'Payment',
      accessorFn: row => describeOfferPayment(row, now),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) =>
        row.original.promoted_entry_paid ? null : (
          <div className="flex flex-wrap items-center gap-2">
            {/* MYK9-3406: a mailed check is recorded on the entry's form, on Entry Forms. A dog
                with no owner on record has no form, so there is nowhere to record it. */}
            {row.original.joined_via === 'mail_in' &&
              row.original.promoted_entry_id &&
              row.original.promoted_entry_has_form && (
                <Link
                  to={getEntryManagementHref({ showId, entryId: row.original.promoted_entry_id })}
                  className={buttonVariants({ variant: 'default' })}
                >
                  <Receipt className="mr-1 h-4 w-4" />
                  Record check
                </Link>
              )}
            <Button variant="outline" disabled={offline} onClick={() => onWithdraw(row.original)}>
              <Undo2 className="mr-1 h-4 w-4" />
              Withdraw offer
            </Button>
            {offline && (
              <span className="text-xs text-muted-foreground" data-testid="waitlist-online-only">
                Online only
              </span>
            )}
          </div>
        ),
      meta: { interactive: true },
      enableSorting: false,
      enableHiding: false,
    },
  ];
}

export function OfferedWaitlistTable({
  showId,
  offers,
  onSetActionDialog,
  offline = false,
  now,
}: OfferedWaitlistTableProps) {
  // "Not paid in time" is judged against when this list was first drawn; the expiry job closes a
  // lapsed offer within minutes, and the row then leaves the list.
  const [drawnAt] = useState(() => new Date());
  const at = now ?? drawnAt;
  const columns = useMemo(
    () =>
      buildColumns(showId, at, offline, offer =>
        onSetActionDialog({ open: true, action: 'withdraw', entry: offer })
      ),
    [showId, at, offline, onSetActionDialog]
  );

  return (
    <Card data-testid="waitlist-offered-group">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Send className="h-5 w-5" />
          Offered ({offers.length})
        </CardTitle>
        <CardDescription>
          Spots offered and waiting for payment. Times are in each trial&apos;s time zone.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable tableId="waitlist-offered" columns={columns} data={offers} loading={false} />
      </CardContent>
    </Card>
  );
}
