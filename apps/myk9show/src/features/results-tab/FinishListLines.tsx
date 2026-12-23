import { useId, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, Circle, Info, Minus } from 'lucide-react';
import { Link } from 'react-router-dom';

import { buttonVariants } from '@/components/ui/button';
import type { FinishListItem } from '@/features/show-closeout/finishList';
import { cn } from '@/lib/utils';

import { finishActionLabel } from './finishLayout';

/** The line's words: its label, then any deadline and note as quieter lines under it. */
function LineText({ item }: { item: FinishListItem }) {
  return (
    <span className="min-w-0">
      <span className="block">{item.label}</span>
      {item.deadlineText && (
        <span className="block text-xs text-muted-foreground">{item.deadlineText}</span>
      )}
      {item.note && <span className="block text-xs text-muted-foreground">{item.note}</span>}
    </span>
  );
}

/**
 * One state, one mark (MYK9-3249): a check only for confirmed done, an open circle for work left,
 * a dash with words for what this screen cannot check, and an information mark for advice. The
 * words beside each mark say the same thing, so colour is never the only signal.
 */
function StateMark({ state }: { state: FinishListItem['state'] }) {
  if (state === 'done') {
    return <CheckCircle2 className="h-4 w-4 flex-none text-emerald-600" aria-label="Done" />;
  }
  if (state === 'open') {
    return <Circle className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />;
  }
  if (state === 'unknown') {
    return <Minus className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />;
  }
  return <Info className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />;
}

/**
 * The next step, promoted above both columns (MYK9-3249): the first open line of the Finish list,
 * shown here once and not again below. The whole card is one link; its filled "button" is the
 * page's one primary action. A line whose action is inline (off-desk pull flags) has no link, so
 * the card holds that inline list instead.
 */
export function FinishNextStep({ item, inline }: { item: FinishListItem; inline?: ReactNode }) {
  const labelId = useId();
  const detailId = useId();
  const subtitle =
    item.key === 'close' ? 'Opens the close step and its checks' : 'Next step before closing';
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block font-semibold">
          {item.label}
        </span>
        <span id={detailId}>
          <span className="block text-sm text-muted-foreground">{subtitle}</span>
          {item.deadlineText && (
            <span className="block text-sm text-muted-foreground">{item.deadlineText}</span>
          )}
          {item.note && <span className="block text-sm text-muted-foreground">{item.note}</span>}
        </span>
      </span>
      {item.href !== null && (
        <span
          aria-hidden="true"
          className={cn(buttonVariants(), 'min-h-11 w-full flex-none justify-center sm:w-auto')}
        >
          {finishActionLabel(item)}
        </span>
      )}
    </>
  );
  return (
    <div data-next-step={item.key} className="rounded-lg border border-primary bg-card">
      {item.href === null ? (
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">{body}</div>
      ) : (
        // The card is one link named by its line, like every other line of the list; the
        // subtitle and deadline describe it.
        <Link
          to={item.href}
          aria-labelledby={labelId}
          aria-describedby={detailId}
          className="flex flex-col gap-3 rounded-lg px-4 py-3 hover:bg-muted/50 sm:flex-row sm:items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {body}
        </Link>
      )}
      {inline && <div className="px-4 pb-4">{inline}</div>}
    </div>
  );
}

/** One group of the Finish list ("Review before closing", "Wrap up"): a heading and its lines. */
export function FinishListGroup({
  title,
  items,
  renderAfter,
  className,
}: {
  title: string;
  items: readonly FinishListItem[];
  /** Anything that belongs under a line, such as the off-desk pull flags. */
  renderAfter?: (item: FinishListItem) => ReactNode;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title} className={cn('space-y-1', className)}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <ul className="divide-y">
        {items.map(item => (
          <li key={item.key} data-state={item.state}>
            {item.href === null ? (
              <div
                className={cn(
                  'flex min-h-11 items-center gap-2 py-1 text-sm',
                  item.state !== 'open' && 'text-muted-foreground'
                )}
              >
                <StateMark state={item.state} />
                <LineText item={item} />
              </div>
            ) : (
              <Link
                to={item.href}
                className={cn(
                  // Wraps the verb under the words when enlarged text leaves no room (MYK9-3342).
                  'flex min-h-11 flex-wrap items-center gap-x-2 rounded-md py-1 text-sm hover:bg-muted/50',
                  item.state !== 'open' && 'text-muted-foreground'
                )}
              >
                <StateMark state={item.state} />
                <span className="min-w-0 flex-1 basis-24">
                  <LineText item={item} />
                </span>
                {/* The line's label names the link; the verb beside it is a visual cue only. It may wrap
                    onto two lines rather than run past a narrow phone at enlarged text. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex max-w-full items-center gap-1 font-medium',
                    item.state === 'open' ? 'text-primary' : 'text-muted-foreground'
                  )}
                >
                  {finishActionLabel(item)}
                  <ArrowRight className="h-4 w-4" />
                </span>
              </Link>
            )}
            {renderAfter?.(item)}
          </li>
        ))}
      </ul>
    </section>
  );
}
