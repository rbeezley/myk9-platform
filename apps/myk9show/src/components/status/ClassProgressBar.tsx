import { cn } from '@/lib/utils';

/**
 * Scored over total for one class, as a bar. Shared by the Ringside class card and the Show Desk
 * schedule card, so the two read alike (MYK9-2143). Draw it only when the count is known and
 * there is something to score.
 */
export function ClassProgressBar({
  label,
  done,
  total,
  className,
  fillClassName,
}: {
  /** What the bar measures, for screen readers ("Container Novice scoring progress"). */
  label: string;
  done: number;
  total: number;
  className?: string;
  /** The filled part. Show Desk draws scored dogs green (done); Ringside keeps the brand color. */
  fillClassName?: string;
}) {
  const shown = Math.min(done, total);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={shown}
      aria-valuetext={`${shown} of ${total} scored`}
      className={cn('h-2 min-w-12 flex-1 overflow-hidden rounded-full bg-muted', className)}
    >
      <div
        className={cn('h-full rounded-full bg-primary transition-[width]', fillClassName)}
        style={{ width: `${total > 0 ? (shown / total) * 100 : 0}%` }}
      />
    </div>
  );
}
