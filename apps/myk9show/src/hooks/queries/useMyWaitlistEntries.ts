import { useCallback, useEffect, useMemo } from 'react';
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

const isHeld = (entry: WaitListEntry) => entry.status === 'waiting' || entry.status === 'offered';

/**
 * The held positions plus the offer a link names, read in ONE fetch so the two
 * can never disagree (MYK9-3328). The linked row wins, and is kept when it has
 * closed so the page can say what happened to it.
 */
async function readWaitlist(exhibitorId: string, linkedId: string | null) {
  const [list, linked] = await Promise.all([
    supabase
      .from('waitlist_entries')
      .select(WAITLIST_ENTRY_SELECT)
      .eq('exhibitor_id', exhibitorId)
      .in('status', ['waiting', 'offered'])
      .order('created_at', { ascending: true }),
    linkedId
      ? supabase
          .from('waitlist_entries')
          .select(WAITLIST_ENTRY_SELECT)
          .eq('exhibitor_id', exhibitorId)
          .eq('id', linkedId)
          .maybeSingle()
      : null,
  ]);
  if (list.error) throw list.error;
  const toEntry = (row: unknown) => mapWaitlistEntry(row as WaitlistEntryRow, exhibitorId);
  const held = (list.data as unknown[]).map(toEntry);
  // A failed or empty linked read (a mistyped link) leaves the held list as it is.
  const row = linked && !linked.error && linked.data ? toEntry(linked.data) : null;
  if (!row) return { linkedId, rows: held };
  const rows = held.some(entry => entry.id === row.id)
    ? held.flatMap(entry => (entry.id !== row.id ? [entry] : isHeld(row) ? [row] : []))
    : held;
  if (rows.some(entry => entry.id === row.id)) return { linkedId, rows };
  return { linkedId, rows: [row, ...rows] };
}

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

  const listKey = [...MY_WAITLIST_KEY, exhibitorId];
  const query = useQuery({
    // The link is not part of the key: a link that changes re-reads this one list,
    // and a failed re-read keeps what is on screen.
    queryKey: listKey,
    queryFn: () => readWaitlist(exhibitorId!, focusedOfferId),
    enabled: !!exhibitorId,
  });
  const { refetch } = query;

  // The held list can be minutes old when a notification is tapped.
  useEffect(() => {
    if (!exhibitorId || !focusedOfferId) return;
    const key = [...MY_WAITLIST_KEY, exhibitorId];
    // A first read still in flight may have started for an earlier link.
    void queryClient.cancelQueries({ queryKey: key }).then(() => refetch());
  }, [exhibitorId, focusedOfferId, queryClient, refetch]);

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
    onError: () => invalidateMyWaitlist(),
  });

  const decline = useMutation({
    mutationFn: async (waitlistEntryId: string) => {
      const { data, error } = await supabase.functions.invoke('decline-waitlist-offer', {
        body: { waitlist_entry_id: waitlistEntryId },
      });
      if (error) throw new Error('We could not decline this offer. Please try again.');
      return data as { already_closed?: boolean } | null;
    },
    onSuccess: data => {
      // A page filter can hide the place that says so (MYK9-3328).
      if (data?.already_closed) toast.info('This offer had already closed.');
      else toast.success('You declined this spot.');
      invalidateMyWaitlist();
    },
    onError: () => invalidateMyWaitlist(),
  });

  // A closed row stays only while its link does; a cached one must not outlive it.
  const entries = useMemo(
    () =>
      query.data?.rows.filter(entry => isHeld(entry) || entry.id === focusedOfferId) ?? NO_ENTRIES,
    [query.data, focusedOfferId]
  );
  // True from the render the link changes, before the re-read has started.
  const isReadingLink =
    !!focusedOfferId &&
    (query.isFetching ||
      (query.data?.linkedId !== focusedOfferId && !query.isError && !query.isPaused));

  const refetchWaitlistOffers = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return {
    entries,
    /**
     * Positions the exhibitor actually HOLDS. A closed offer a link pulled in to be
     * explained is in `entries` but never on My Shows' Waitlist chip (MYK9-417).
     */
    activePositionCount: entries.filter(isHeld).length,
    isLoading: query.isLoading,
    /** The linked offer is still being read; what is on screen may be about to move. */
    isReadingLink,
    error: query.error?.message ?? null,
    withdraw,
    startPayment,
    decline,
    refetchWaitlistOffers,
  };
}
