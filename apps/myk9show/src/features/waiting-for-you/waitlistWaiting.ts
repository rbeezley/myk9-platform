import type { RunOutOfferEntry } from './runOutOffers';
import type { WaitingList } from './types';
import type { WaitlistSpots } from './waitlistSpots';

/** Offers that ran out in one class. */
export interface RunOutInClass {
  classId: string;
  className: string;
  count: number;
}

/** A class with a spot to offer, and the dog next in line for it (null until its name is read). */
export interface OpenSpotInClass {
  classId: string;
  className: string;
  /** The class's trial, so the card can say which one (MYK9-2834). */
  trialId: string | null;
  nextDogName: string | null;
  /** The waiting row the offer goes to (MYK9-2834); null when no dog is in line. */
  nextEntryId: string | null;
  /** How that dog joined: a mail-in dog gets no payment link. */
  nextJoinedVia: 'online' | 'mail_in' | null;
}

/**
 * What the Waitlist list has waiting for a person: offers that ran out (the run-out notice) and
 * classes with a spot to offer (the page's "spot open" line). `count` is the one number the Show
 * Desk pill and the Actions menu row show: the run-out offers plus one per class with a spot.
 * `openSpots` is empty when the show offers spots automatically or the judge-day figures are not
 * known.
 */
export interface WaitlistWaiting {
  count: number;
  /**
   * Everyone on the show's waitlists (waiting plus offered), whether or not anything needs a person
   * (MYK9-3186). Entry Forms shows it as a link to the Waitlist. Unset where the caller has no read.
   */
  onWaitlist?: number;
  runOut: RunOutInClass[];
  openSpots: OpenSpotInClass[];
  /**
   * Whether an empty list could be an unread answer: a read or the offering setting is not current
   * (not read, failed, parked, offline), or the show's offering waits for a person and the
   * judge-day figures are not known. Unset where the caller does not ask.
   */
  incomplete?: boolean;
}

/**
 * Groups `findRunOutOffers`' rows by class and adds the classes `findOpenWaitlistSpots` found
 * open, so `count` equals what the Waitlist page shows as needing her.
 */
export function summarizeWaitlistWaiting(input: {
  runOut: WaitingList<RunOutOfferEntry>;
  classNameById: ReadonlyMap<string, string>;
  /** `findOpenWaitlistSpots`' answer; null while the judge-day figures are not loaded. */
  spots?: WaitlistSpots | null;
  /** The show's automatic offering is off, so an open spot waits for a person. */
  spotsWaitForAPerson?: boolean;
  /** The offering setting is current. Pass it (with `readCurrent`) to get `incomplete` back. */
  settingRead?: boolean;
  /** The waitlist read behind the rows is current, not a cached answer after a failed re-read. */
  readCurrent?: boolean;
  dogNameById?: ReadonlyMap<string, string> | undefined;
  /** Waiting plus offered rows across the show's classes. */
  onWaitlist?: number;
  /**
   * The show is closed (`isShowClosedOut`): a run-out offer can no longer be accepted, so it asks
   * for nothing (MYK9-3819). The Waitlist page still lists it.
   */
  showClosed?: boolean;
}): WaitlistWaiting {
  const runOut = input.showClosed ? { count: 0, rows: [] } : input.runOut;
  const byClass = new Map<string, RunOutInClass>();
  for (const offer of runOut.rows) {
    const found = byClass.get(offer.classId);
    if (found) found.count += 1;
    else {
      byClass.set(offer.classId, {
        classId: offer.classId,
        className: input.classNameById.get(offer.classId) ?? 'a class',
        count: 1,
      });
    }
  }
  const { spots } = input;
  const openSpots: OpenSpotInClass[] =
    input.spotsWaitForAPerson && spots && !spots.unknown
      ? spots.rows.map(row => ({
          classId: row.classId,
          className: row.className,
          trialId: row.trialId,
          nextDogName: row.nextInLine
            ? (input.dogNameById?.get(row.nextInLine.dogId) ?? null)
            : null,
          nextEntryId: row.nextInLine?.id ?? null,
          nextJoinedVia: row.nextInLine?.joinedVia ?? null,
        }))
      : [];
  return {
    count: runOut.count + openSpots.length,
    ...(input.onWaitlist !== undefined && { onWaitlist: input.onWaitlist }),
    runOut: [...byClass.values()],
    openSpots,
    ...(input.settingRead !== undefined && {
      incomplete:
        !input.settingRead ||
        input.readCurrent === false ||
        (input.spotsWaitForAPerson === true && (!spots || spots.unknown)),
    }),
  };
}
