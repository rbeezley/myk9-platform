import type { ClassSpotState } from '@/features/waiting-for-you';
import { formatMonthDay } from '@/lib/format/dates';
import { waitlistDogName } from './spotEntry';
import type { WaitlistEntry } from './types';

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

interface SpotOpenNoticeProps {
  spot: ClassSpotState;
  /** The row behind `spot.nextInLine`, from the class's whole queue (a search never hides it). */
  nextEntry: WaitlistEntry | null;
  /** The show's automatic-offer setting: only an explicit false recommends a dog. */
  autoOffer: boolean | null;
  offline: boolean;
}

/**
 * Says whether a spot is open in this class and, if not, which limit is in the way. A spot is open
 * only when the class's own limit AND the judge's day both have room. Offering stays a person's
 * action: the notice names who is next in line, and their row carries the one main button.
 */
export function SpotOpenNotice({ spot, nextEntry, autoOffer, offline }: SpotOpenNoticeProps) {
  const held = spot.openOffers.length;
  const offered = `${held} offered, waiting for payment`;

  let text: string | null = null;
  if (spot.reason === 'open') {
    const count = `${spot.spotsOpen} ${plural(spot.spotsOpen, 'spot', 'spots')} open`;
    const open = spot.mailInOnly ? `${count}, held for mail-in entries` : count;
    const joined = nextEntry?.created_at
      ? ` (joined ${formatMonthDay(new Date(nextEntry.created_at))})`
      : '';
    text = [
      held > 0 ? `${open} · ${offered}` : open,
      autoOffer === false && nextEntry
        ? ` ${spot.mailInOnly ? 'Next mailed dog' : 'Next in line'}: ${waitlistDogName(nextEntry)}${joined}`
        : '',
    ]
      .filter(Boolean)
      .join('.');
  } else if (spot.reason === 'offers-cover-spots') {
    // The offers hold these spots, so none of them is called open (MYK9-3498).
    text = `${offered} · none left to offer`;
  } else if (spot.reason === 'limits-unknown') {
    text = offline
      ? "You're offline, so open spots can't be checked against the judge and trial limits. Offers need a connection."
      : 'Open spots are checked against the judge and trial limits, which could not be read just now.';
  } else {
    text = spot.explanation;
  }
  if (!text) return null;

  return (
    <p
      className="border-b bg-muted/40 px-4 py-2 text-sm"
      role="status"
      data-testid="waitlist-spot-notice"
      data-reason={spot.reason}
    >
      {text}
    </p>
  );
}
