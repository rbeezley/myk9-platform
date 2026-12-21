/**
 * The wait-list actions My Shows hands to "Needs your attention" (Review price and pay) and to the
 * wait-list places (Decline, Leave the waitlist), wired once so both read the same pending and
 * error state (MYK9-3294). It also owns the page-wide pieces the places used to own: the 30-second
 * clock that turns a passed claim-by time into "checking", the refetch while an offer is being
 * checked, and the `?waitlistOffer=` deep link, which lands on whichever element carries
 * `waitlistOfferTargetId(id)`.
 *
 * @module MyEntriesPage/modules/useWaitlistActions
 */

import React from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import type { useMyWaitlistEntries } from '@/hooks/queries/useMyWaitlistEntries';
import type { WaitListEntry } from '@/types/waitlist-types';
import { getOfferDisplayState, waitlistOfferTargetId } from './waitlistOfferState';

type WaitlistQuery = ReturnType<typeof useMyWaitlistEntries>;

export interface WaitlistActions {
  now: Date;
  onWithdraw: (id: string) => void;
  isWithdrawing: boolean;
  onStartPayment: (entryId: string, waitlistEntryId: string) => void;
  onDecline: (id: string) => void;
  payingEntryId: string | null;
  decliningOfferId: string | null;
  paymentError: string | null;
  paymentErrorOfferId: string | null;
  declineError: string | null;
  declineErrorOfferId: string | null;
  focusedOfferId: string | null;
}

export function useWaitlistActions(
  waitlist: WaitlistQuery,
  focusedOfferId: string | null,
  searchParams: URLSearchParams,
  setSearchParams: SetURLSearchParams
): { actions: WaitlistActions; onFocusCapture: (event: React.FocusEvent) => void } {
  const { entries, withdraw, startPayment, decline, refetchWaitlistOffers } = waitlist;
  const [now, setNow] = React.useState(() => new Date());
  const [handledId, setHandledId] = React.useState<string | null>(null);
  const scrolledRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // A passed claim-by time reads "checking" until the server says where the offer stands.
  React.useEffect(() => {
    if (!entries.some((entry: WaitListEntry) => getOfferDisplayState(entry, now) === 'checking'))
      return;
    void refetchWaitlistOffers();
    const retry = window.setTimeout(() => void refetchWaitlistOffers(), 30_000);
    return () => window.clearTimeout(retry);
  }, [entries, now, refetchWaitlistOffers]);

  // Scroll to and focus the offer a link named, once; a focus the person moved stays theirs. Runs
  // after every page render, not only when the list changes: the target mounts with the page body,
  // which can render after the wait-list read has already settled (loading skeleton first).
  React.useEffect(() => {
    if (!focusedOfferId || handledId === focusedOfferId || scrolledRef.current === focusedOfferId)
      return;
    const target = document.getElementById(waitlistOfferTargetId(focusedOfferId));
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.focus({ preventScroll: true });
    scrolledRef.current = focusedOfferId;
  });

  const onFocusCapture = (event: React.FocusEvent) => {
    if (focusedOfferId && event.target.id === waitlistOfferTargetId(focusedOfferId))
      setHandledId(focusedOfferId);
  };

  // An action writes the offer into the URL so its outcome survives a reload; that is not a link
  // arriving, so it must not scroll the person away from the place they acted on.
  const keepOfferInUrl = (id: string) => {
    scrolledRef.current = id;
    const next = new URLSearchParams(searchParams);
    next.set('waitlistOffer', id);
    setSearchParams(next, { replace: true });
  };

  return {
    onFocusCapture,
    actions: {
      now,
      onWithdraw: id => withdraw.mutate(id),
      isWithdrawing: withdraw.isPending,
      onStartPayment: (entryId, waitlistEntryId) => {
        keepOfferInUrl(waitlistEntryId);
        startPayment.mutate({ entryId, waitlistEntryId });
      },
      onDecline: id => {
        keepOfferInUrl(id);
        decline.mutate(id);
      },
      payingEntryId: startPayment.isPending ? (startPayment.variables?.entryId ?? null) : null,
      decliningOfferId: decline.isPending ? (decline.variables ?? null) : null,
      paymentError: startPayment.error?.message ?? null,
      paymentErrorOfferId: startPayment.isError
        ? (startPayment.variables?.waitlistEntryId ?? null)
        : null,
      declineError: decline.error?.message ?? null,
      declineErrorOfferId: decline.isError ? (decline.variables ?? null) : null,
      focusedOfferId,
    },
  };
}
