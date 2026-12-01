/**
 * The day-of-show fee a show PRINTS (MYK9-2644): the amount when it is above 0, otherwise null.
 *
 * A blank or 0 day-of fee means "no separate day-of tier, follow the pre-entry fee" (migration
 * 20260829030000), never "day-of entries are free". So "Day-of: $0" must not appear on the
 * premium, the public show pages or the show overview; they print no day-of line instead. A club
 * that takes no day-of entries leaves the fee blank and closes entries before the show.
 */
export function printableDayOfFee(raw: number | string | null | undefined): number | null {
  const amount = typeof raw === 'string' ? Number.parseFloat(raw.replace(/[$,\s]/g, '')) : raw;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : null;
}
