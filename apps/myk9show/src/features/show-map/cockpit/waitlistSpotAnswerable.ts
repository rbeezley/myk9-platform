import type { WaitlistWaiting } from '@/features/waiting-for-you/waitlistWaiting';
import { useWaitlistSpotDismissalStore, waitlistSpotKey } from './waitlistSpotDismissalStore';

export type OpenSpot = WaitlistWaiting['openSpots'][number];

/** Open spots with a dog next in line that the secretary has not put away with Not now. */
export function answerableSpots(
  waitlist: WaitlistWaiting | null,
  dismissed: ReadonlySet<string>
): OpenSpot[] {
  return (waitlist?.openSpots ?? []).filter(
    spot =>
      spot.nextEntryId !== null && !dismissed.has(waitlistSpotKey(spot.classId, spot.nextEntryId))
  );
}

/**
 * Whether a waitlist spot is waiting for an answer, so Needs attention can say so while folded
 * (MYK9-2968): the offer itself lives inside the open strip.
 */
export function useWaitlistSpotPending(waitlist: WaitlistWaiting | null): boolean {
  const dismissed = useWaitlistSpotDismissalStore(state => state.dismissed);
  return answerableSpots(waitlist, dismissed).length > 0;
}
