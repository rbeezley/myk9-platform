import { useEffect, useMemo, useState } from 'react';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { StoreShow } from '@/types/show-types';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useNow } from '@/hooks/useNow';
import { MAX_TIMEOUT_MS } from '@/features/_shared/landing/entryOpenBoundary';
import { resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { getEntryCloseAvailability, type EntryCloseAvailability } from './entryCloseGuard';

/**
 * Milliseconds until the next opening or closing moment of the window, for whichever sides are
 * set. The guard closes on the close day alone, so unlike the landing page's day-boundary timer
 * this needs only one date (a close-only show must flip on time too). Null when none is ahead.
 */
function msUntilNextWindowMoment(
  fields: Parameters<typeof resolveEntryWindow>[0],
  timeZone: string,
  now: Date
): number | null {
  const window = resolveEntryWindow(fields, timeZone);
  const ahead = [window.opensAt, window.closesAt]
    .map(moment => (moment ? moment.getTime() - now.getTime() : 0))
    .filter(wait => wait > 0);
  return ahead.length ? Math.min(...ahead) : null;
}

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
 * (`msUntilNextWindowMoment`) wakes the gate at the exact opening or closing moment, so an open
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
    let wait: number | null;
    try {
      wait = msUntilNextWindowMoment(
        { entryOpenDate, entryOpenTime, entryCloseDate, entryCloseTime },
        timeZone,
        new Date()
      );
    } catch {
      return; // an unrecognised zone: the minute tick still keeps the gate current
    }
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
