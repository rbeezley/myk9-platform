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

/** Every wait-list place carries `data-waitlist-place={id}`, whatever else it is. */
const placeSelector = (id: string) => `[data-waitlist-place="${CSS.escape(id)}"]`;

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
  // The offer a Decline is waiting on: its outcome lands on the PLACE the person acted on. `inUrl`
  // turns true once the link names it, so a later link naming another offer supersedes it.
  const outcomeRef = React.useRef<{ id: string; inUrl: boolean } | null>(null);
  // The offer an action of the person's wrote into the link: not an arriving link, so it gets no
  // arriving-link highlight (focus, where the outcome lands, shows its own ring).
  const [actionOfferId, setActionOfferId] = React.useState<string | null>(null);

  // Once the link moves to another offer, the action's link is history: an arrival there later is
  // an arriving link again and gets its highlight.
  React.useEffect(() => {
    if (actionOfferId && focusedOfferId && focusedOfferId !== actionOfferId) setActionOfferId(null);
  }, [actionOfferId, focusedOfferId]);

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

  // Two landings, kept apart (MYK9-3294):
  // - A link that ARRIVES with `?waitlistOffer=` lands once on where the offer is handled: its
  //   Needs your attention item while open, otherwise the place that explains it.
  // - A Decline the person made lands on that place, and only once the place shows the outcome
  //   (declined, or the decline error). The wait-list read reloads in between (skeleton, then the
  //   declined row pulled to the top), so landing earlier would point at a row about to move.
  // Runs after every render, not only when the list changes: targets mount with the page body,
  // which can render after the wait-list read has already settled.
  React.useEffect(() => {
    const pending = outcomeRef.current;
    if (pending && focusedOfferId === pending.id) pending.inUrl = true;
    else if (pending?.inUrl) outcomeRef.current = null;
    const outcomeId = outcomeRef.current?.id ?? null;
    if (outcomeId) {
      const entry = entries.find((item: WaitListEntry) => item.id === outcomeId);
      const state = entry ? getOfferDisplayState(entry, now) : null;
      const failed = decline.isError && decline.variables === outcomeId;
      const settled = failed || (state !== null && state !== 'offered' && state !== 'checking');
      const place = settled ? document.querySelector<HTMLElement>(placeSelector(outcomeId)) : null;
      if (!place) return;
      outcomeRef.current = null;
      scrolledRef.current = outcomeId;
      place.scrollIntoView({ behavior: 'smooth', block: 'center' });
      place.focus({ preventScroll: true });
      return;
    }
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

  // An action writes the offer into the URL so its outcome stays on the page (the read then keeps a
  // terminal offer); that is not a link arriving, so the arriving-link landing never runs for it.
  const keepOfferInUrl = (id: string) => {
    scrolledRef.current = id;
    setActionOfferId(id);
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
        outcomeRef.current = { id, inUrl: false };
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
      focusedOfferId: focusedOfferId === actionOfferId ? null : focusedOfferId,
    },
  };
}
