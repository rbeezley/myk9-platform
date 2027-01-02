import { useEffect, useRef } from 'react';
import { features } from '@/config/features';
import { requestScheduler } from '@/services/database/requestScheduler';

/** The longest the form may keep background reads waiting, whatever it is still doing. */
export const ENTRY_FORM_HOLD_MS = 6_000;

/**
 * MYK9-3883: while the entry form is opening, the device's own background reads (sync downloads,
 * message threads, heartbeats) wait, so they are not ahead of the form in the server's queue.
 * Writes and screen reads are never held. Ends when the form settles, when it is left, or after
 * `ENTRY_FORM_HOLD_MS`, and happens once per visit.
 */
export function useHoldBackgroundReads(settled: boolean): void {
  const release = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    // The scheduler's kill switch turns this off with the rest of it.
    if (!features.requestScheduler) return undefined;
    release.current = requestScheduler.holdLane('background', ENTRY_FORM_HOLD_MS);
    return () => release.current?.();
  }, []);
  useEffect(() => {
    if (settled) release.current?.();
  }, [settled]);
}
