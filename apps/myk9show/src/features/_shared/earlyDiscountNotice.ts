/**
 * MYK9-3101: the plain line that tells an exhibitor when the early-entry price ends and what it
 * becomes (wording chosen by the owner, 2026-12-16). Same rule as the price itself
 * (`isEarlyDiscountOver`), so the line can never disagree with the total.
 *
 * "Regular" because a declared junior handler pays the junior fee, which the date does not move
 * (Codex, PR 5340).
 *
 * Shown only when the club set a discount date AND the day-of fee is above the pre-entry fee:
 * without a higher price to end into, the date changes nothing and saying so would mislead.
 */
import { formatEntryDate } from '@/lib/format/dates';
import { earlyDiscountLastDay, isEarlyDiscountOver } from './earlyDiscountPrice';

export interface EarlyDiscountNoticeInput {
  earlyDiscountEndsOn?: string | null | undefined;
  preEntryFee?: string | null | undefined;
  dayOfShowFee?: string | null | undefined;
  /** First trial day. A date on or after it is stale (the premium prints nothing for it either). */
  startDate?: string | null | undefined;
}

function parseFee(value: string | null | undefined): number | null {
  const fee = parseFloat((value ?? '').replace(/[$,]/g, ''));
  return Number.isFinite(fee) && fee >= 0 ? fee : null;
}

function formatMoney(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

export function earlyDiscountNotice(
  show: EarlyDiscountNoticeInput | undefined,
  timeZone: string | null | undefined,
  now: Date = new Date()
): string | null {
  if (!show) return null;
  const lastDay = earlyDiscountLastDay(show.earlyDiscountEndsOn);
  const pre = parseFee(show.preEntryFee);
  const dayOf = parseFee(show.dayOfShowFee);
  if (!lastDay || pre === null || dayOf === null || !(dayOf > pre)) return null;
  const firstTrialDay = (show.startDate ?? '').slice(0, 10);
  if (firstTrialDay && lastDay >= firstTrialDay) return null;
  const when = formatEntryDate(lastDay, { style: 'long' });
  if (!when) return null;
  const over = isEarlyDiscountOver({ earlyDiscountEndsOn: lastDay, timeZone, now }, pre, dayOf);
  return over
    ? `The early-entry discount ended ${when}.`
    : `Early-entry price through ${when}. After that the regular entry fee is ${formatMoney(dayOf - pre)} higher.`;
}
