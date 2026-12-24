import type { GeneratedPremium } from '@/types/premium-types';
import { classAllowsWaitlist } from '@/utils/classAllowsWaitlist';
import { entryPick } from '@/features/_shared/entryWindowPick';
import { formatPremiumClassLabel } from './premiumClassLabel';
import { formatPremiumEntryMoment } from './premiumEntryWindow';
import { printableDayOfFee } from '@/features/_shared/dayOfFee';

/**
 * MYK9-2231 (owner decision, 2026-11-19): the waitlist, class-fee and move-up lines a premium
 * prints. Each returns null (nothing prints in any style) when it has nothing to say.
 */
type PremiumTrial = GeneratedPremium['trials'][number];
type PremiumClass = PremiumTrial['classes'][number];
type PremiumShow = GeneratedPremium['show'];
type WaitlistRuleFacts = Partial<
  Pick<
    PremiumShow,
    | 'waitlistLimit'
    | 'waitlistCloseDate'
    | 'waitlistCloseTime'
    | 'entryCloseDate'
    | 'entryCloseTime'
    | 'entryWindowTimeZone'
  >
>;
type WaitlistShowFacts = Pick<PremiumShow, 'allowWaitlist'> & WaitlistRuleFacts;
type ClassComparator = (a: PremiumClass, b: PremiumClass) => number;

/**
 * The classes of one trial that take a waitlist, by trial. A class's own setting wins over the
 * show's (MYK9-1019, the one live rule). No promise about how a spot is offered.
 */
export function premiumTrialWaitlistText(
  trial: Pick<PremiumTrial, 'classes'>,
  show: WaitlistShowFacts,
  comparator: ClassComparator
): string | null {
  const optedOut = (trial.classes ?? []).some(c => typeof c.allowWaitlist === 'boolean');
  const labels = [
    ...new Set(
      (trial.classes ?? [])
        .filter(c => classAllowsWaitlist(c.allowWaitlist, show.allowWaitlist))
        .sort(comparator)
        .map(formatPremiumClassLabel)
    ),
  ];
  if (labels.length === 0) {
    // AKC Scent Work Ch. 3 s.20: the premium says whether a waitlist is offered, so a show that
    // switched waitlists off says so. A premium generated before the setting existed stays silent.
    return typeof show.allowWaitlist === 'boolean' || optedOut ? 'No waitlist is offered.' : null;
  }
  return `Classes taking a waitlist: ${labels.join(', ')}. ${premiumWaitlistRuleText(show)}`;
}

/**
 * MYK9-3059 (AKC Scent Work Ch. 3 s.20): a premium that offers a waitlist states its size and its
 * closing date and time. A blank size says so; a blank closing time says the waitlist ends with entries.
 */
export function premiumWaitlistRuleText(show: WaitlistRuleFacts): string {
  const limit =
    typeof show.waitlistLimit === 'number' && show.waitlistLimit > 0
      ? `The waitlist holds up to ${show.waitlistLimit} ${show.waitlistLimit === 1 ? 'entry' : 'entries'}`
      : 'The waitlist has no size limit';
  // The server ends the wait list at the earlier of its own closing time and the entry close.
  const earlier = earlierThanEntryClose(show.waitlistCloseDate, show.waitlistCloseTime, show);
  const moment = earlier
    ? formatPremiumEntryMoment(earlier.day, earlier.time, show.entryWindowTimeZone)
    : null;
  return moment ? `${limit} and closes ${moment}.` : `${limit} and closes when entries close.`;
}

/**
 * A setting's own closing moment held to the entry close, as the server holds it (the wait list,
 * MYK9-3059; the draw period, MYK9-3091). Undefined when the setting has no day of its own.
 */
function earlierThanEntryClose(
  date: string | null | undefined,
  time: string | null | undefined,
  show: Pick<WaitlistRuleFacts, 'entryCloseDate' | 'entryCloseTime'>
) {
  const own = entryPick(date, time, 'close');
  const entries = entryPick(show.entryCloseDate, show.entryCloseTime, 'close');
  return own && entries && `${entries.day} ${entries.time}` < `${own.day} ${own.time}`
    ? entries
    : own;
}

type DrawPeriodFacts = Partial<
  Pick<
    PremiumShow,
    | 'entryMethod'
    | 'drawCloseDate'
    | 'drawCloseTime'
    | 'drawRan'
    | 'drawHeldOn'
    | 'drawHeldTime'
    | 'drawHeldPlace'
    | 'entryOpenDate'
    | 'entryOpenTime'
    | 'entryCloseDate'
    | 'entryCloseTime'
    | 'entryWindowTimeZone'
  >
>;

/**
 * MYK9-3091 (AKC Scent Work s.26): a random-draw show states its draw period. Draw entries are taken
 * until the draw period ends (the earlier of its own end and the entry close); the draw is held after
 * it, and entries after the draw are first received until entries close. An end at or before entries open
 * is ignored, as the server ignores it. Null on any other show and
 * on a premium generated before the setting (no entry method to go by).
 */
export function premiumDrawPeriodText(show: DrawPeriodFacts): string | null {
  if (show.entryMethod !== 'random_draw') return null;
  const ends = drawPeriodEnd(show);
  const held = premiumDrawHeldText(show);
  if (!ends) {
    return `Entries are taken by random draw. The draw period ends when entries close: entries received by then go into the draw, which is held after that.${held}`;
  }
  const entries = entryPick(show.entryCloseDate, show.entryCloseTime, 'close');
  const moment = formatPremiumEntryMoment(ends.day, ends.time, show.entryWindowTimeZone);
  // Only a window still open after the draw period gets the first-received sentence.
  const after =
    !entries || `${ends.day} ${ends.time}` < `${entries.day} ${entries.time}`
      ? ' Entries received after the draw are taken in the order received until entries close.'
      : '';
  return `Entries are taken by random draw. The draw period ends ${moment}: entries received by then go into the draw, which is held after that.${held}${after}`;
}

/**
 * MYK9-3071 (AKC Scent Work s.26): where the secretary stated when and where the draw is held, as a
 * sentence to follow the draw period. Empty when none of it is stated; the time follows the day and
 * is read in the show's zone, the place follows both.
 */
function premiumDrawHeldText(show: DrawPeriodFacts): string {
  const place = show.drawHeldPlace?.trim();
  const when = formatPremiumEntryMoment(
    show.drawHeldOn,
    show.drawHeldTime,
    show.entryWindowTimeZone
  );
  if (!when && !place) return '';
  if (when && place) return ` The draw is held ${when}, at ${place}.`;
  return when ? ` The draw is held ${when}.` : ` The draw is held at ${place}.`;
}

/**
 * The draw period end to print as its own moment, or null when it ends with entries. Once the draw
 * has run, the end it recorded stands as it is. Before that, as the server: an end at or before
 * entries open is ignored, and one at or after the entry close is the entry close.
 */
export function drawPeriodEnd(show: DrawPeriodFacts): { day: string; time: string } | null {
  if (show.drawRan) return entryPick(show.drawCloseDate, show.drawCloseTime, 'close') ?? null;
  const own = entryPick(show.drawCloseDate, show.drawCloseTime, 'close');
  if (!own) return null;
  const key = `${own.day} ${own.time}`;
  const opens = entryPick(show.entryOpenDate, show.entryOpenTime, 'open');
  if (opens && key <= `${opens.day} ${opens.time}`) return null;
  const entries = entryPick(show.entryCloseDate, show.entryCloseTime, 'close');
  if (entries && key >= `${entries.day} ${entries.time}`) return null;
  return own;
}

const formatFee = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/**
 * The pre-entry fee of each class with its own fee (classes.entry_fee above 0, MYK9-1931). A
 * class fee equal to the show's pre-entry fee prints nothing. Day-of pricing stays with the
 * show's fee table (owner decision on MYK9-2231). Each class and fee prints once.
 */
export function premiumTrialClassFeeText(
  trial: Pick<PremiumTrial, 'classes'>,
  show: Pick<PremiumShow, 'preEntryFee'>,
  comparator: ClassComparator
): string | null {
  const parts = [
    ...new Set(
      (trial.classes ?? [])
        .filter(
          c => typeof c.entryFee === 'number' && c.entryFee > 0 && c.entryFee !== show.preEntryFee
        )
        .sort(comparator)
        .map(c => `${formatPremiumClassLabel(c)} ${formatFee(c.entryFee as number)}`)
    ),
  ];
  return parts.length > 0 ? `Class fees (pre-entry): ${parts.join('; ')}.` : null;
}

/**
 * MYK9-3065 (AKC Ch. 3 s.11, UKC "pre-entry only"): whether the club takes day-of-trial entries.
 * A premium generated before the column (absent or null) prints nothing rather than guess.
 * `closes` is the already-formatted closing moment, so the sentence never repeats a stale one.
 */
export function premiumDayOfEntryText(
  show: Pick<PremiumShow, 'acceptsDayOfEntries'> & { earlyDiscountEndsOn?: string | null },
  closes: string | null,
  discountEnds: string | null = null
): string | null {
  if (typeof show.acceptsDayOfEntries !== 'boolean') return null;
  if (!show.acceptsDayOfEntries) {
    return 'Pre-entry only. No entries are taken on the day of the trial.';
  }
  const base = closes
    ? `Day-of-trial entries are accepted. Entries close ${closes}, on the day of the trial.`
    : 'Day-of-trial entries are accepted.';
  // MYK9-3085: AKC s.11, a club that discounts early entries states when the discount ends.
  return discountEnds ? `${base} The early-entry discount ends ${discountEnds}.` : base;
}

/**
 * MYK9-3183: the day-of fee a premium prints. A pre-entry-only show (accepts_day_of_entries
 * false) prints none, even when a stale fee is still stored; absent/null keeps the old rule.
 */
export function premiumPrintableDayOfFee(
  show: Pick<PremiumShow, 'dayOfFee' | 'acceptsDayOfEntries'> | null | undefined
): number | null {
  if (show?.acceptsDayOfEntries === false) return null;
  return printableDayOfFee(show?.dayOfFee);
}

/** The owner's exact wording; null (no line) on a premium generated before the column. */
export function premiumClassChangeText(
  show: Pick<PremiumShow, 'allowClassChangesAfterClose'>
): string | null {
  if (typeof show.allowClassChangesAfterClose !== 'boolean') return null;
  return show.allowClassChangesAfterClose
    ? "Class changes, including move-ups, may be requested after entries close. Each request needs the trial secretary's approval."
    : 'Class changes cannot be requested after entries close.';
}
