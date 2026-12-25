import { useId, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, Circle, Info, Minus } from 'lucide-react';
import { Link } from 'react-router-dom';

import { buttonVariants } from '@/components/ui/button';
import type { FinishListItem } from '@/features/show-closeout/finishList';
import { cn } from '@/lib/utils';

import { finishActionLabel, finishRowVerb } from './finishLayout';

/**
 * One state, one mark (MYK9-3249): a check only for confirmed done, an open circle for work left,
 * a dash with words for what this screen cannot check. The words beside each mark say the same
 * thing, so colour is never the only signal.
 */
function StateMark({ state }: { state: FinishListItem['state'] }) {
  if (state === 'done') {
    return <CheckCircle2 className="h-5 w-5 flex-none text-success" aria-label="Done" />;
  }
  const Mark = state === 'open' ? Circle : Minus;
  return <Mark className="h-5 w-5 flex-none text-muted-foreground" aria-hidden="true" />;
}

const READY_TEXT =
  'Every check myK9 can make is done. It cannot tell whether results were printed.';

/**
 * The next step, promoted above both columns (MYK9-3249): the first line that can be acted on,
 * shown here once and not again below. The whole card is one link; its filled "button" is the
 * page's one primary action. A line whose action is inline (off-desk pull flags) has no link, so
 * the card holds that inline list instead. `ready` = nothing is left but closing.
 */
export function FinishNextStep({
  item,
  ready,
  inline,
}: {
  item: FinishListItem;
  ready: boolean;
  inline?: ReactNode;
}) {
  const detailId = useId();
  const subtitle = ready ? READY_TEXT : (item.deadlineText ?? 'Next step');
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{ready ? 'Ready to close' : item.label}</span>
        <span id={detailId}>
          <span className="block text-sm text-muted-foreground">{subtitle}</span>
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
    <div
      data-next-step={item.key}
      className={cn(
        'rounded-lg border',
        ready ? 'border-success/40 bg-success/10' : 'border-primary/20 bg-primary/5'
      )}
    >
      {item.href === null ? (
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">{body}</div>
      ) : (
        // The card is one link named by its line, like every other line of the list; the
        // subtitle and deadline describe it.
        <Link
          to={item.href}
          aria-label={item.label}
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

/** One line of the list: its mark, its words, and the verb that goes there. */
export function FinishLine({
  item,
  note = item.note,
}: {
  item: FinishListItem;
  note?: string | undefined;
}) {
  const detailId = useId();
  const quiet = item.state === 'done';
  const detail = [note, item.deadlineText].filter(Boolean);
  const words = (
    <span className="min-w-0 flex-1 basis-24">
      <span className={cn('block', !quiet && 'font-medium')}>{item.label}</span>
      {detail.length > 0 && (
        <span id={detailId}>
          {detail.map(text => (
            <span key={text} className="block text-xs text-muted-foreground">
              {text}
            </span>
          ))}
        </span>
      )}
    </span>
  );
  const rowClass = cn(
    // Wraps the verb under the words when enlarged text leaves no room (MYK9-3342).
    'flex min-h-11 flex-wrap items-center gap-x-3 py-2 text-sm',
    quiet && 'text-muted-foreground'
  );
  if (item.href === null) {
    return (
      <div className={rowClass}>
        <StateMark state={item.state} />
        {words}
      </div>
    );
  }
  return (
    <Link
      to={item.href}
      aria-label={item.label}
      aria-describedby={detail.length > 0 ? detailId : undefined}
      className={cn(rowClass, 'rounded-md hover:bg-muted/50')}
    >
      <StateMark state={item.state} />
      {words}
      {/* The label names the link; the verb beside it is a visual cue only. It may wrap rather
          than run past a narrow phone at enlarged text. */}
      <span
        aria-hidden="true"
        className="ml-auto inline-flex max-w-full items-center gap-1 text-right font-medium text-primary"
      >
        {finishRowVerb(item)}
        <ArrowRight className="h-4 w-4 flex-none" />
      </span>
    </Link>
  );
}

/** One group of the Finish list: a heading, its lines, and anything that closes the group. */
export function FinishListGroup({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={cn('space-y-1', className)}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Advice reads as one quiet line, never as work left. */
export function FinishAdvice({ item }: { item: FinishListItem }) {
  const inner = (
    <>
      <Info className="h-4 w-4 flex-none" aria-hidden="true" />
      <span className="min-w-0">{item.label}</span>
    </>
  );
  const adviceClass = 'flex min-h-11 items-center gap-2 py-1 text-xs text-muted-foreground';
  return item.href === null ? (
    <p className={adviceClass}>{inner}</p>
  ) : (
    <Link
      to={item.href}
      className={cn(adviceClass, 'rounded-md underline-offset-4 hover:underline')}
    >
      {inner}
    </Link>
  );
}
