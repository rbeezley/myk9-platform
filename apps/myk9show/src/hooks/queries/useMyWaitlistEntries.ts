import { useCallback, useEffect, useMemo, useState } from 'react';
import { SHOW_NOT_PUBLISHED_LABEL } from '@/lib/showNotPublished';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { toast } from 'sonner';
import {
  deleteWaitlistEntryAndEvict,
  WaitlistEntryNotDeletedError,
  WAITLIST_ENTRY_CHANGED_MESSAGE,
} from '@/services/database/waitlists/deleteWaitlistEntry';
import { getTrialTimezone } from '@/features/registries';
import {
  WAITLIST_CARD_PAUSED_MESSAGE,
  isPayoutsOffRefusal,
} from '@/features/payments/cardPausedCopy';
import { readPaymentLinkServerMessage } from '@/components/entries/management/paymentLinkMessages';
import type { WaitListEntry } from '@/types/waitlist-types';

/** Stable empty result. `query.data ?? []` would allocate a fresh array on
 * every render, which alone is enough to defeat the memo below. */
const NO_ENTRIES: WaitListEntry[] = [];

interface WaitlistEntryRow {
  id: string;
  class_id: string;
  position: number;
  status: 'waiting' | 'offered' | 'accepted' | 'declined' | 'expired' | 'withdrawn';
  joined_via: 'online' | 'mail_in' | null;
  offered_at: string | null;
  offer_expires_at: string | null;
  promoted_entry_id: string | null;
  created_at: string;
  classes: {
    name: string;
    trials: {
      id: string;
      date?: string | null;
      timezone: string | null;
      shows: { name: string } | null;
    } | null;
  } | null;
  dogs: { name: string | null; call_name: string | null } | null;
  exhibitor_profiles: {
    people: { first_name: string | null; last_name: string | null } | null;
  } | null;
}

const MY_WAITLIST_KEY = ['my-waitlist-entries'] as const;
const MY_FOCUSED_WAITLIST_OFFER_KEY = ['my-focused-waitlist-offer'] as const;

/** Whether the held list and the linked row's own read tell different stories (MYK9-3371). */
function linkDisagrees(entries: WaitListEntry[], linkId: string, linked: WaitListEntry | null) {
  const listed = entries.find(entry => entry.id === linkId);
  if (linked?.status !== 'waiting' && linked?.status !== 'offered') return !!listed;
  return listed?.status !== linked.status || listed.offerExpiresAt !== linked.offerExpiresAt;
}

interface StartWaitlistPaymentInput {
  entryId: string;
  waitlistEntryId: string;
}

function mapWaitlistEntry(row: WaitlistEntryRow, exhibitorId: string): WaitListEntry {
  const person = row.exhibitor_profiles?.people;
  const exhibitorName = person
    ? `${person.first_name ?? ''} ${person.last_name ?? ''}`.trim()
    : 'Unknown';
  return {
    id: row.id,
    classId: row.class_id,
    className: row.classes?.name ?? 'Unknown Class',
    showName: row.classes?.trials?.shows?.name ?? SHOW_NOT_PUBLISHED_LABEL,
    exhibitorId,
    exhibitorName,
    dogId: null,
    dogName: row.dogs?.call_name ?? row.dogs?.name ?? 'Unknown Dog',
    handlerId: null,
    position: row.position,
    status: row.status,
    joinedVia: row.joined_via,
    offeredAt: row.offered_at,
    offerExpiresAt: row.offer_expires_at,
    trialTimezone: getTrialTimezone(row.classes?.trials),
    trialDate: row.classes?.trials?.date ?? null,
    promotedEntryId: row.promoted_entry_id,
    createdAt: row.created_at,
  };
}

const WAITLIST_ENTRY_SELECT = `
  id,
  class_id,
  position,
  status,
  joined_via,
  offered_at,
  offer_expires_at,
  promoted_entry_id,
  created_at,
  classes (
    name,
    trials (
      id,
      date,
      timezone,
      shows ( name )
    )
  ),
  dogs ( name, call_name ),
  exhibitor_profiles (
    people!person_id ( first_name, last_name )
  )
`;

export function useMyWaitlistEntries(
  exhibitorId: string | undefined,
  focusedOfferId: string | null = null
) {
  const queryClient = useQueryClient();
  // The draw card on My Shows reads the same offers; refresh it with the waitlist (MYK9-3045).
  const invalidateMyWaitlist = () => {
    queryClient.invalidateQueries({ queryKey: [...MY_WAITLIST_KEY, exhibitorId] });
    queryClient.invalidateQueries({ queryKey: ['entry-draw-requests', exhibitorId ?? ''] });
  };

  const query = useQuery({
    queryKey: [...MY_WAITLIST_KEY, exhibitorId],
    queryFn: async (): Promise<WaitListEntry[]> => {
      const { data, error } = await supabase
        .from('waitlist_entries')
        .select(WAITLIST_ENTRY_SELECT)
        .eq('exhibitor_id', exhibitorId!)
        .in('status', ['waiting', 'offered'])
        .order('created_at', { ascending: true });

      if (error) throw error;

      return (data as unknown as WaitlistEntryRow[]).map(row =>
        mapWaitlistEntry(row, exhibitorId!)
      );
    },
    enabled: !!exhibitorId,
  });

  // Keep the normal list limited to active positions. A notification deep link
  // may arrive after the cron has closed the offer, so fetch only that owned row
  // separately to explain its terminal state without creating a history view.
  const focusedOfferQuery = useQuery({
    queryKey: [...MY_FOCUSED_WAITLIST_OFFER_KEY, exhibitorId, focusedOfferId],
    queryFn: async (): Promise<WaitListEntry | null> => {
      const { data, error } = await supabase
        .from('waitlist_entries')
        .select(WAITLIST_ENTRY_SELECT)
        .eq('id', focusedOfferId!)
        .eq('exhibitor_id', exhibitorId!)
        .maybeSingle();

      if (error) throw error;
      return data ? mapWaitlistEntry(data as unknown as WaitlistEntryRow, exhibitorId!) : null;
    },
    enabled: !!exhibitorId && !!focusedOfferId,
    // A link reads its row afresh each time it is followed: that read is what notices a stale list.
    staleTime: 0,
  });

  const withdraw = useMutation({
    // Evicts the replica row only when the server confirms the delete: a spot
    // offered a moment earlier matches nothing under the DELETE policy, and
    // evicting it would hide a live offer (MYK9-1000).
    mutationFn: (waitlistEntryId: string) =>
      deleteWaitlistEntryAndEvict(waitlistEntryId, WAITLIST_ENTRY_CHANGED_MESSAGE),
    onSuccess: () => {
      invalidateMyWaitlist();
    },
    // Refetch so the spot shows where it really stands, and say why.
    onError: error => {
      invalidateMyWaitlist();
      toast.error(
        error instanceof WaitlistEntryNotDeletedError
          ? error.message
          : 'We could not withdraw this dog from the waitlist. Please try again.'
      );
    },
  });

  const invalidateWaitlistOffer = (waitlistEntryId: string) => {
    invalidateMyWaitlist();
    queryClient.invalidateQueries({
      queryKey: [...MY_FOCUSED_WAITLIST_OFFER_KEY, exhibitorId, waitlistEntryId],
    });
  };

  const startPayment = useMutation({
    mutationFn: async ({ entryId, waitlistEntryId }: StartWaitlistPaymentInput): Promise<void> => {
      const returnUrl = new URL('/exhibitor/entries', window.location.origin);
      returnUrl.searchParams.set('waitlistOffer', waitlistEntryId);

      const { data, error } = await supabase.functions.invoke('stripe-payment-link', {
        body: {
          entry_ids: [entryId],
          success_url: returnUrl.toString(),
          cancel_url: returnUrl.toString(),
        },
      });
      if (error || !data?.url) {
        // MYK9-2166: the club's payouts are off, so card payment is paused for this show.
        const response = (error as { context?: Response } | null)?.context;
        const serverMessage = error ? await readPaymentLinkServerMessage(error) : undefined;
        if (isPayoutsOffRefusal(response?.status ?? null, serverMessage)) {
          throw new Error(WAITLIST_CARD_PAUSED_MESSAGE);
        }
        throw new Error('We could not start payment. Please try again.');
      }

      window.location.assign(data.url);
    },
    onError: (_error, variables) => invalidateWaitlistOffer(variables.waitlistEntryId),
  });

  const decline = useMutation({
    mutationFn: async (waitlistEntryId: string) => {
      const { data, error } = await supabase.functions.invoke('decline-waitlist-offer', {
        body: { waitlist_entry_id: waitlistEntryId },
      });
      if (error) throw new Error('We could not decline this offer. Please try again.');
      return data as { already_closed?: boolean } | null;
    },
    onSuccess: (data, waitlistEntryId) => {
      // A page filter can hide the place that says so (MYK9-3328).
      if (data?.already_closed) toast.info('This offer had already closed.');
      else toast.success('You declined this spot.');
      invalidateWaitlistOffer(waitlistEntryId);
    },
    onError: (_error, waitlistEntryId) => invalidateWaitlistOffer(waitlistEntryId),
  });

  const entries = query.data ?? NO_ENTRIES;
  const focusedOffer = focusedOfferQuery.data;
  // Memoised because WaitListSection runs an effect over this array that can
  // call back into a refetch. An unstable identity turned that into a loop:
  // refetch -> new array -> effect re-fires -> refetch. The trigger is real —
  // returning from Stripe with `?waitlistOffer=<id>` for an offer that has
  // expired but is still in `offered` state, so it is not in the active list
  // and arrives only through the focused query.
  const combinedEntries = useMemo(
    () =>
      focusedOffer && !entries.some(entry => entry.id === focusedOffer.id)
        ? [focusedOffer, ...entries]
        : entries,
    [entries, focusedOffer]
  );

  const { refetch: refetchActiveWaitlistOffers } = query;

  // The list stays the only source for held rows. When the linked row's fresh read disagrees with
  // it, read the whole list again, once per linked read, rather than merging the two (MYK9-3371).
  const [rereadFor, setRereadFor] = useState(0);
  const linkedReadAt = focusedOfferQuery.dataUpdatedAt;
  const listIsSettled = query.data !== undefined && !query.isFetching;
  const needsReread =
    !!focusedOfferId &&
    focusedOffer !== undefined &&
    !focusedOfferQuery.isFetching &&
    listIsSettled &&
    rereadFor !== linkedReadAt &&
    linkDisagrees(entries, focusedOfferId, focusedOffer);
  useEffect(() => {
    if (!needsReread) return;
    void refetchActiveWaitlistOffers().then(result => {
      setRereadFor(linkedReadAt);
      if (result.isError) {
        toast.error('We could not refresh your waitlist.', {
          action: { label: 'Try again', onClick: () => void refetchActiveWaitlistOffers() },
        });
      }
    });
  }, [needsReread, linkedReadAt, refetchActiveWaitlistOffers]);
  // A failed second read leaves a row known to be out of date.
  const listKnownStale =
    query.isError &&
    query.data !== undefined &&
    focusedOffer !== undefined &&
    !!focusedOfferId &&
    linkDisagrees(entries, focusedOfferId, focusedOffer);
  /** A followed link is not read yet: don't settle on its row. */
  const isSettlingLink =
    !!focusedOfferId &&
    (focusedOfferQuery.isFetching || query.isFetching || needsReread || listKnownStale);

  const { refetch: refetchFocusedWaitlistOffer } = focusedOfferQuery;
  const refetchWaitlistOffers = useCallback(async () => {
    await refetchActiveWaitlistOffers();
    if (focusedOfferId) await refetchFocusedWaitlistOffer();
  }, [focusedOfferId, refetchActiveWaitlistOffers, refetchFocusedWaitlistOffer]);

  return {
    entries: combinedEntries,
    /**
     * Positions the exhibitor actually HOLDS — the active query alone, which is
     * filtered to `waiting`/`offered`. Deliberately not `combinedEntries.length`:
     * that list can carry a terminal offer pulled in by `?waitlistOffer=` purely
     * so its expiry can be explained, and counting a dead offer as a position
     * would put it on My Shows' Waitlist chip (MYK9-417).
     */
    activePositionCount: entries.length,
    isLoading: query.isLoading || focusedOfferQuery.isLoading,
    isSettlingLink,
    error: query.error?.message ?? focusedOfferQuery.error?.message ?? null,
    withdraw,
    startPayment,
    decline,
    refetchWaitlistOffers,
  };
}
