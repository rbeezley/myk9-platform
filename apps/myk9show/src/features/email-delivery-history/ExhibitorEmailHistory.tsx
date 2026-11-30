import { useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase-client';
import { DeliveryHistoryRow } from './DeliveryHistoryRow';
import { type EmailDeliveryCursor, type EmailDeliverySupabaseClient } from './api';
import {
  fetchShowEmailDeliveryHistoryForRecipients,
  normalizeRecipientEmails,
} from './recipientsHistory';
import { normalizeEmailDeliveryRow } from './readModel';

export interface ExhibitorEmailResend {
  /** The form's registration; "Resend confirmation" sends its confirmation again. */
  registrationId: string;
  onResend: (registrationId: string) => void;
  disabled: boolean;
}

interface ExhibitorEmailHistoryProps {
  showId: string;
  /** The form's dog owners' addresses (MYK9-2506); one history across all of them. */
  recipientEmails: readonly string[];
  /**
   * MYK9-2599: the form's registration. A receipt is hidden only when it has a related id that
   * differs from this one (another form's receipt). A receipt with no related id cannot be tied
   * to any form, so it stays listed.
   */
  registrationId?: string | undefined;
}

/**
 * MYK9-2403: one exhibitor's emails for one show, read from the same delivery history as
 * Messages → Email delivery (same RPC, same labels), narrowed to their address. It never says
 * "no emails sent" unless the server answered with none.
 */
export function ExhibitorEmailHistory({
  showId,
  recipientEmails,
  registrationId,
}: ExhibitorEmailHistoryProps) {
  const emails = normalizeRecipientEmails(recipientEmails);
  const email = emails.join(' or ');
  const query = useInfiniteQuery({
    queryKey: ['show-email-delivery-history', showId, emails.join(',')],
    queryFn: ({ pageParam }) =>
      fetchShowEmailDeliveryHistoryForRecipients({
        supabase: supabase as unknown as EmailDeliverySupabaseClient,
        showId,
        recipientEmails: emails,
        cursor: pageParam,
      }),
    initialPageParam: null as EmailDeliveryCursor | null,
    getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
    enabled: email.length > 0,
    // Delivery status arrives by provider webhook; keep an open form current (as the Messages list does).
    refetchInterval: 60_000,
  });

  // MYK9-2483: the caller says why there is no address, in its one place; nothing to read here.
  if (email.length === 0) return null;

  const rows = (
    query.data?.pages.flatMap(page => page.rows.map(normalizeEmailDeliveryRow)) ?? []
  ).filter(
    row =>
      !registrationId ||
      row.sourceKind !== 'registration_confirmation' ||
      !row.relatedId ||
      row.relatedId === registrationId
  );

  if (query.isPending) {
    const offline = query.fetchStatus === 'paused' || !isOnline();
    return offline ? (
      <p className="mt-3 text-sm text-muted-foreground" role="status">
        Delivery status needs a connection. Reconnect to see the emails sent to this exhibitor.
      </p>
    ) : (
      <p className="mt-3 text-sm text-muted-foreground" role="status">
        Loading emails…
      </p>
    );
  }

  if (query.isError && rows.length === 0) {
    return (
      <div className="mt-3">
        <p className="text-sm text-muted-foreground">
          Delivery status needs a connection and isn’t available right now.
        </p>
        <button
          type="button"
          className="mt-2 min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-muted"
          onClick={() => void query.refetch()}
        >
          Try again
        </button>
      </div>
    );
  }

  const showMore = query.hasNextPage ? (
    <button
      type="button"
      className="mt-3 min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-muted"
      onClick={() => void query.fetchNextPage()}
      disabled={query.isFetchingNextPage}
    >
      {query.isFetchingNextPage ? 'Loading…' : 'Show more'}
    </button>
  ) : null;

  // The server may still have this form's emails on a later page: never say "none" before then.
  if (rows.length === 0 && query.hasNextPage) return showMore;

  if (rows.length === 0) {
    return (
      <p className="mt-3 text-sm text-muted-foreground">
        No emails sent to {email} for this show yet.
      </p>
    );
  }

  return (
    <>
      <div className="mt-3 space-y-3" role="list" aria-label="Emails sent to this exhibitor">
        {rows.map(row => (
          <DeliveryHistoryRow
            key={row.id}
            row={row}
            forExhibitor
            showRecipient={emails.length > 1}
          />
        ))}
      </div>
      {showMore}
    </>
  );
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine;
}
