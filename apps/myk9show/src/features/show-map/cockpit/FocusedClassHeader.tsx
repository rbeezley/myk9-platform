import { useRef, type ReactNode } from 'react';

import { usePublishedHeightVar } from '@/hooks/usePublishedHeightVar';
import { cn } from '@/lib/utils';
import {
  FOCUSED_CLASS_HEADER_CLASS,
  FOCUSED_CLASS_HEADER_CLASS_IN_PANEL,
  FOCUSED_CLASS_HEADER_HEIGHT_VAR,
  type FocusedClassPinMode,
} from '@/components/shows/ShowDetails/showStickyLayout';

/**
 * The focused class's name, one-line facts and inline settings (`children`). Pinned under the
 * show header while the class's checklist and exhibitors scroll (MYK9-1266); its height is published so focused controls scroll
 * to just below it. Stacked, it pins to the page under the show header; split, the card lives in a
 * sticky panel with its own scroll (FOCUSED_CLASS_PANEL_CLASS) and the header pins to the panel's top.
 * Wherever it pins it is compact (MYK9-1989): pinned at full size it took most of a laptop's
 * window and left room for one entry.
 */
export function FocusedClassHeader({
  eyebrow,
  title,
  facts,
  pinMode = 'none',
  menu,
  compact = false,
  actions,
  summary,
  children,
}: {
  eyebrow: string;
  title: string;
  facts: string;
  /** The split's own-scroll panel: pin to the panel's top, not the page offset. */
  pinMode?: FocusedClassPinMode;
  /** The ⋯ Actions menu, pinned top-right like the trial card's. */
  menu?: ReactNode;
  /**
   * Where the header pins (a laptop's height is scarce): the name, the eyebrow and the controls on
   * one line (MYK9-1989, MYK9-2379), so the class's entries start right under it.
   */
  compact?: boolean;
  /** Buttons on the name's line, before the menu. */
  actions?: ReactNode;
  /** The status and values under the name: in place of `facts` when compact, after them otherwise. */
  summary?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  usePublishedHeightVar(ref, FOCUSED_CLASS_HEADER_HEIGHT_VAR);
  return (
    <div
      ref={ref}
      data-testid="focused-class-header"
      data-compact={compact ? 'true' : undefined}
      className={cn(
        'rounded-t-xl border-b [container-type:inline-size]',
        compact ? 'px-[min(1rem,5vw)] py-1' : 'p-[min(1.25rem,6.25vw)]',
        pinMode === 'panel'
          ? FOCUSED_CLASS_HEADER_CLASS_IN_PANEL
          : pinMode === 'page'
            ? FOCUSED_CLASS_HEADER_CLASS
            : 'bg-card'
      )}
    >
      {compact ? (
        <>
          {/* The one row: the name group and the actions; inside the group the label wraps under rather than truncating (the name truncates, full name in its title). */}
          {/* Two lines at every width (MYK9-2968, the approved mockup): the name and the
              controls, then the status, the judge, the times and the trial in grey. */}
          <div className="flex flex-nowrap items-center gap-x-2">
            <h2
              className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight max-sm:[@container(width<12rem)]:whitespace-normal max-sm:[@container(width<12rem)]:break-words"
              title={title}
            >
              {title}
            </h2>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              {menu}
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm leading-5 text-muted-foreground">
            {summary && <div className="min-w-0 max-w-full">{summary}</div>}
            {/* A plain grey fact, not a terracotta label: color is for the one action. */}
            <span title={eyebrow} className="shrink-0">
              {summary ? '· ' : ''}
              {eyebrow}
            </span>
          </div>
        </>
      ) : (
        <div className="flex items-start justify-between gap-2 max-sm:[@container(width<12rem)]:flex-col">
          <div className="min-w-0 max-sm:[@container(width<12rem)]:max-w-full">
            <h2 className="text-2xl font-semibold tracking-tight max-sm:[@container(width<12rem)]:hyphens-auto max-sm:[@container(width<12rem)]:break-words">
              {title}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {[eyebrow, facts].filter(Boolean).join(' · ')}
            </p>
            {summary && <div className="mt-2">{summary}</div>}
            {/* Under the facts, not beside a name that wraps on a phone (MYK9-2968). */}
            {actions && (
              <div className="-ml-2.5 mt-1 flex flex-wrap items-center gap-1">{actions}</div>
            )}
          </div>
          {menu && (
            <div className="-mr-2 -mt-2 flex shrink-0 items-center gap-1 max-sm:[@container(width<12rem)]:mt-0">
              {menu}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
