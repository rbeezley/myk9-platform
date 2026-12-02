import { useEffect, useMemo, useState } from 'react';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { StoreShow } from '@/types/show-types';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useNow } from '@/hooks/useNow';
import {
  MAX_TIMEOUT_MS,
  msUntilEntryDayBoundary,
} from '@/features/_shared/landing/entryOpenBoundary';
import { getEntryCloseAvailability, type EntryCloseAvailability } from './entryCloseGuard';

export interface EntryCloseAvailabilityInput {
  showId: string;
  show:
    | (Pick<StoreShow, 'startDate' | 'entryOpenDate' | 'entryCloseDate'> & {
        entryOpenTime?: StoreShow['entryOpenTime'];
        entryCloseTime?: StoreShow['entryCloseTime'];
        status?: StoreShow['status'] | undefined;
      })
    | undefined;
  isLateEntryMode: boolean;
  workflowMode: WorkflowMode;
}

/**
 * The wizard's entry-open / entry-close gate, decided as INSTANTS in the show's own
 * entry-window zone (MYK9-676, MYK9-2687).
 *
 * `submit_show_entries` compares `now()` with the show's opening and closing moments (the day
 * plus the stored time, in the first trial's zone). The zone comes from the trial store through
 * `useEntryWindowTimezone`, the same source as the fee tier, and the comparison runs through
 * the shared `entryWindowMoment` helper, so a 5:00 PM close refuses from 5:01 PM.
 *
 * The clock re-reads each minute (`useNow`) and a timeout armed for the next boundary
 * (`msUntilEntryDayBoundary`) wakes the gate at the exact opening or closing moment, so an open
 * wizard flips to its closed state without a remount.
 *
 * While the zone is not yet known the hook answers with its documented fallback; the Payment
 * submit is separately refused until `isReady`.
 */
export function useEntryCloseAvailability({
  showId,
  show,
  isLateEntryMode,
  workflowMode,
}: EntryCloseAvailabilityInput): EntryCloseAvailability {
  const { timeZone } = useEntryWindowTimezone(showId);
  const startDate = show?.startDate;
  const entryOpenDate = show?.entryOpenDate;
  const entryCloseDate = show?.entryCloseDate;
  const entryOpenTime = show?.entryOpenTime;
  const entryCloseTime = show?.entryCloseTime;
  const showStatus = show?.status;

  const clockMs = useNow(60 * 1000);
  const [boundaryMs, setBoundaryMs] = useState(0);
  const nowMs = Math.max(clockMs, boundaryMs);

  useEffect(() => {
    const wait = msUntilEntryDayBoundary(entryOpenDate, entryCloseDate, timeZone, new Date(), {
      entryOpenTime,
      entryCloseTime,
    });
    if (wait === null) return;
    const id = setTimeout(() => setBoundaryMs(Date.now()), Math.min(wait + 250, MAX_TIMEOUT_MS));
    return () => clearTimeout(id);
  }, [entryOpenDate, entryCloseDate, entryOpenTime, entryCloseTime, timeZone, boundaryMs]);

  return useMemo(
    () =>
      getEntryCloseAvailability({
        showId,
        startDate,
        entryOpenDate,
        entryCloseDate,
        entryOpenTime,
        entryCloseTime,
        now: nowMs,
        entryWindowTimezone: timeZone,
        showStatus,
        isLateEntryMode,
        workflowMode,
      }),
    [
      showId,
      startDate,
      entryOpenDate,
      entryCloseDate,
      entryOpenTime,
      entryCloseTime,
      nowMs,
      timeZone,
      showStatus,
      isLateEntryMode,
      workflowMode,
    ]
  );
}
