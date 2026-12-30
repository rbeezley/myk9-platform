import { useMemo } from 'react';
import { useRegistrationNeededEntries } from '@/hooks/useRegistrationNeededEntries';
import { computeSettleDate } from '@/features/payments/payoutLedger';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { useWaitlistWaitingState } from './useWaitlistWaiting';
import { findEntryRefundsToDecide } from './refundsToDecide';
import type { ShowDeskWaitingInput } from '@/features/show-map/showDeskWaitingSignals';

/**
 * Everything Show Desk's "waiting for you" pills read, each from its one calculation. A field is
 * `undefined` (or `null` for the waitlist) while it is not known, and the pill is then left out
 * rather than shown as a zero.
 */
export function useShowDeskWaiting(input: {
  showId: string;
  entries: ReadonlyMap<string, EntryManagementEntry> | undefined;
  /**
   * `shows.end_date`: a payout can go three days after it at the earliest (`computeSettleDate`).
   * That day is eligibility, not a promise (MYK9-2172).
   */
  showEndDate?: string | null | undefined;
  /** The show's calendar (its trials' IANA zone), for "today" in the payout wording. */
  timeZone?: string | null | undefined;
  /** The viewer manages the show; otherwise nothing is read. */
  enabled: boolean;
  /** The show is closed: a run-out offer asks for nothing (MYK9-3819). */
  showClosed?: boolean;
}): ShowDeskWaitingInput {
  const { showId, entries, showEndDate, timeZone, enabled, showClosed = false } = input;
  const list = useMemo(() => (entries ? [...entries.values()] : []), [entries]);
  // The roster waits for the show's entries (MYK9-2975): the pills need them first anyway.
  const held = useRegistrationNeededEntries(showId, list, { rosterEnabled: entries !== undefined });
  const { waiting: waitlist, loading: waitlistLoading } = useWaitlistWaitingState(
    showId,
    enabled,
    showClosed
  );
  // The Pulls menu count is this same call over the same entries (MYK9-2099).
  const refunds = useMemo(() => findEntryRefundsToDecide(list), [list]);
  // Saved decisions not read: the count could include a refund already denied, so no pill claims
  // it (MYK9-2099). The Pulls list says the decisions did not load.
  const refundsKnown = entries !== undefined && refunds.decisionsUnknown === 0;
  const loading = waitlistLoading || (entries !== undefined && held.isPending);
  const heldEntries = entries ? held.count : undefined;
  // One object while nothing changes: the cockpit snapshot is rebuilt from it (MYK9-3678).
  return useMemo(
    () => ({
      loading,
      heldEntries,
      waitlist,
      refundsToDecide: refundsKnown
        ? {
            count: refunds.count,
            payoutDate: computeSettleDate(showEndDate ?? null),
            timeZone: timeZone ?? null,
          }
        : undefined,
    }),
    [loading, heldEntries, waitlist, refundsKnown, refunds, showEndDate, timeZone]
  );
}
