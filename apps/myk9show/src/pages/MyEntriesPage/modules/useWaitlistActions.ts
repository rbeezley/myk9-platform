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
}

export function useWaitlistActions(
  waitlist: WaitlistQuery,
  linkedOfferId: string | null,
  searchParams: URLSearchParams,
  setSearchParams: SetURLSearchParams
): WaitlistActions {
  const { entries, withdraw, startPayment, decline, refetchWaitlistOffers, isSettlingLink } =
    waitlist;
  const [now, setNow] = React.useState(() => new Date());
  // The link value last seen, so a CHANGE of `?waitlistOffer=` is what counts as a link arriving.
  const seenLinkRef = React.useRef<string | null | undefined>(undefined);
  // The link value an action of the person's wrote: when it shows up, it is not an arrival.
  const actionLinkRef = React.useRef<string | null>(null);
  // An arrived link still waiting for its target to mount (the page body can render after the
  // wait-list read settles, behind a skeleton).
  const arrivalRef = React.useRef<string | null>(null);
  // The offer a Decline is waiting on: its outcome lands on the PLACE the person acted on.
  const outcomeRef = React.useRef<string | null>(null);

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

  // Two landings, kept apart (MYK9-3294). Each is one-shot; neither leaves any highlight state
  // behind, because focus itself (with its ring) is the only indicator.
  // - A link ARRIVING (the `?waitlistOffer=` value changes, and not to the value an action just
  //   wrote) lands on where the offer is handled: its Needs your attention item while open,
  //   otherwise the place that explains it.
  // - A Decline lands on the place the person acted on, once that place shows the outcome
  //   (declined, or the decline error). The read reloads in between (skeleton, then the declined
  //   row pulled to the top), so landing earlier would point at a row about to move.
  // A newer arrival replaces a pending Decline landing. Runs after every render: targets mount
  // with the page body, which can render after the wait-list read has already settled.
  React.useEffect(() => {
    if (linkedOfferId !== seenLinkRef.current) {
      seenLinkRef.current = linkedOfferId;
      if (linkedOfferId && linkedOfferId === actionLinkRef.current) {
        actionLinkRef.current = null;
      } else if (linkedOfferId) {
        arrivalRef.current = linkedOfferId;
        outcomeRef.current = null;
        actionLinkRef.current = null;
      }
    }

    const outcomeId = outcomeRef.current;
    if (outcomeId) {
      const entry = entries.find((item: WaitListEntry) => item.id === outcomeId);
      const state = entry ? getOfferDisplayState(entry, now) : null;
      const failed = decline.isError && decline.variables === outcomeId;
      const settled = failed || (state !== null && state !== 'offered' && state !== 'checking');
      const place = settled ? document.querySelector<HTMLElement>(placeSelector(outcomeId)) : null;
      if (place) {
        outcomeRef.current = null;
        land(place);
      }
      return;
    }

    const arrivalId = arrivalRef.current;
    // A held row can be older than the link; land once the link's reads are in (MYK9-3371).
    if (!arrivalId || isSettlingLink) return;
    // An offer being checked can still leave Needs your attention; land once it settles.
    const arrived = entries.find((item: WaitListEntry) => item.id === arrivalId);
    if (arrived && getOfferDisplayState(arrived, now) === 'checking') return;
    const target = document.getElementById(waitlistOfferTargetId(arrivalId));
    if (!target) return;
    arrivalRef.current = null;
    land(target);
  });

  // An action writes the offer into the URL so its outcome stays on the page (the read then keeps a
  // terminal offer); that is not a link arriving.
  const keepOfferInUrl = (id: string) => {
    // Only a write that CHANGES the link is expected to show up; an offer already linked stays put.
    actionLinkRef.current = id === linkedOfferId ? null : id;
    arrivalRef.current = null;
    const next = new URLSearchParams(searchParams);
    next.set('waitlistOffer', id);
    setSearchParams(next, { replace: true });
  };

  return {
    now,
    onWithdraw: id => withdraw.mutate(id),
    isWithdrawing: withdraw.isPending,
    onStartPayment: (entryId, waitlistEntryId) => {
      keepOfferInUrl(waitlistEntryId);
      startPayment.mutate({ entryId, waitlistEntryId });
    },
    onDecline: id => {
      keepOfferInUrl(id);
      outcomeRef.current = id;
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
  };
}

function land(target: HTMLElement) {
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.focus({ preventScroll: true });
}
