/**
 * The calendar date block at the left of a collapsed show row (MYK9-3433 Version D): a month
 * band over the day or days. Decorative for screen readers, because the row's own text already
 * says the dates.
 *
 * @module MyEntriesPage/modules/ShowDateBlock
 */

import { formatShowDateBlock } from './myShowHeaderFormat';

export function ShowDateBlock({
  start,
  end,
}: {
  start?: Date | undefined;
  end?: Date | undefined;
}) {
  const text = formatShowDateBlock(start, end);
  if (!text) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="show-date-block"
      className="flex min-w-20 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-center"
    >
      <span className="bg-primary px-1 py-0.5 text-xs font-bold tracking-wider text-primary-foreground">
        {text.month}
      </span>
      {/* Never wraps "9–10": a phone with larger text widens the block instead. */}
      <span className="whitespace-nowrap px-1 py-1 text-lg font-bold leading-tight text-foreground">
        {text.days}
      </span>
    </span>
  );
}
