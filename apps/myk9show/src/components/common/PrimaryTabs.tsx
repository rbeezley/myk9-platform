import React, { useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useFitTabLayout, type FitTabLayout } from './useFitTabLayout';
import type { LucideIcon } from 'lucide-react';

export interface PrimaryTabDef {
  id: string;
  label: string;
  icon?: LucideIcon | React.ReactElement;
  /** Neutral count badge shown after the label. A string carries a floor such as "3+" or "?". */
  count?: number | string;
  /** Alert-style numeric badge (amber circle) — for unread/attention counts. */
  badge?: number;
  /**
   * The tab's accessible name when its visible text (label plus count) reads badly aloud. It must
   * start with the visible label (WCAG 2.5.3, Label in Name).
   */
  ariaLabel?: string;
  /** Marks the tab for the welcome tour to point at (`data-tour`). */
  tourId?: string;
  /** Shows a small lock icon after the label — for premium-gated tabs. */
  locked?: boolean;
  /**
   * The tab may carry a `count` later (one that loads after the first paint, or is dropped at
   * zero): keep the count's room while there is none, so the strip never changes height.
   */
  reserveCount?: boolean;
}

interface PrimaryTabsProps {
  tabs: PrimaryTabDef[];
  value: string;
  onValueChange: (value: string) => void;
  children?: React.ReactNode;
  /** When this key changes, the active tab resets to the first tab. */
  resetKey?: string;
  className?: string;
  /** Classes for the strip's wrapper, e.g. to pin it under a sticky header. */
  stripClassName?: string | undefined;
  /**
   * Render only the panel when there is a single tab: a one-item tab strip is
   * a label with nothing to switch to. Off by default so other pages keep
   * their strip.
   */
  hideWhenSingle?: boolean;
  /** Accessible name for the tab strip; set it when a page holds more than one strip. */
  ariaLabel?: string;
  /**
   * Fit every tab on screen with nothing to swipe (MYK9-1729, the MYK9-1717 principle). Below
   * `lg` each tab is an equal column with its icon and count on top and its label under them,
   * wrapping; from `lg` the strip is exactly the default scrolling one. Off by default, so other
   * pages keep the scrolling strip at every width.
   */
  fit?: boolean;
  /**
   * Tighter horizontal padding from `sm` up so a long strip fits without scrolling on a desktop
   * card (MYK9-3145: Health Records' six tabs overflowed by 32px at 1280x800). Off by default.
   */
  dense?: boolean;
  /**
   * With `fit`, for a strip whose whole-word labels fill a 310-359px phone exactly (the six show
   * tabs): one step smaller labels and the spare room between tabs (MYK9-3310). Off by default.
   */
  snug?: boolean;
  /**
   * With `fit`, below `lg`: when the tabs no longer fit one row with whole words (enlarged phone
   * text, narrow phones), wrap them into three equal columns, then two, instead of breaking words
   * or scrolling (owner, 2026-12-21). Every tab stays visible in order. Off by default.
   */
  wrapRows?: boolean;
}

/** Fit mode below `sm`: a count rides the tab's top corner so the label keeps its one line. */
const FIT_CORNER_BADGE =
  'max-sm:absolute max-sm:right-0.5 max-sm:top-0.5 max-sm:ml-0 max-sm:h-4 max-sm:min-w-0 max-sm:px-1 max-sm:text-[10px] max-sm:leading-none';

/** A tab that carries a corner count leaves the count's own band free above the label (MYK9-3104). */
const FIT_COUNTED_TAB = 'max-sm:pt-5';
// MYK9-3310: six whole-word tabs need 309px (measured with the six show tabs); below that the
// strip falls back to shrinking tabs that may break a word, so a 260px phone at 150% zoom never
// scrolls sideways. With `wrapRows` the tabs move to a grid before that (owner, 2026-12-21). The literal `309px` appears in both classes: Tailwind needs it spelled out.
const FIT_NARROW_TAB = 'max-[309px]:min-w-0 max-[309px]:flex-auto';
const FIT_NARROW_LABEL = 'max-[309px]:[overflow-wrap:anywhere]';
// `snug`, 310 to 359 px: six whole-word labels fill the strip exactly, so the longest neighbours touched
// ("ReportsDetails"). One step smaller text leaves room between words (owner, 2026-12-21). In em,
// so enlarged text still scales it.
const FIT_SNUG_LABEL = 'max-[359px]:min-[310px]:text-[0.93em]';
// ...and in that range each tab is its own width (44px at least) with the spare room around the
// tabs, not inside the short ones, so the long labels get a gap too and the end labels keep a
// margin from the screen edge (the strip runs full-bleed below 375px).
const FIT_SNUG_TAB =
  'max-[359px]:min-[310px]:flex-none max-[359px]:min-[310px]:w-min max-[359px]:min-[310px]:min-w-11';
const FIT_SNUG_LIST = 'max-[359px]:min-[310px]:justify-around';
// `wrapRows` grid, below `lg` only: equal columns and equal row heights, so the cells line up and
// switching tabs or a count arriving never changes the strip's height. The gap matches
// FIT_GRID_GAP_PX. From `lg` the strip is the scrolling row again.
const FIT_GRID_LIST: Record<Exclude<FitTabLayout, 'row'>, string> = {
  cols3: 'max-lg:grid max-lg:grid-cols-3 max-lg:auto-rows-fr max-lg:gap-0.5 max-lg:py-1',
  cols2: 'max-lg:grid max-lg:grid-cols-2 max-lg:auto-rows-fr max-lg:gap-0.5 max-lg:py-1',
};
// In the grid the selected tab is a tinted cell with a thicker underline, so it does not read as
// a divider between the rows; the count is filled so it stays readable beside a two-line label.
const FIT_GRID_TAB =
  'max-lg:min-w-0 max-lg:gap-x-1.5 max-lg:rounded-md max-lg:!px-0.5 max-lg:border-b-[3px] max-lg:aria-selected:bg-primary/10';
// In the grid the count sits after the label, or under it when the column is narrow, at the
// label's size (not the phone corner badge, which is a fixed 10px), filled so it stays readable.
// `!` because the corner rules are `max-sm` and would otherwise win below 640px.
const FIT_GRID_INLINE_COUNT =
  'max-lg:!static max-lg:!ml-0 max-lg:!h-auto max-lg:!min-w-[1.6em] max-lg:!px-[0.4em] max-lg:!py-0 max-lg:!text-[0.85em] max-lg:!leading-normal';
const FIT_GRID_COUNT = cn(
  FIT_GRID_INLINE_COUNT,
  'max-lg:bg-primary max-lg:text-primary-foreground max-lg:font-semibold'
);
// ...so the label gives up its own line, and the counted tab its corner band.
const FIT_GRID_LABEL = 'max-lg:!order-none max-lg:!w-auto';
const FIT_GRID_COUNTED_TAB = 'max-lg:!pt-1.5';

function hasCornerCount(tab: PrimaryTabDef): boolean {
  return (
    tab.count !== undefined || (tab.badge != null && tab.badge > 0) || tab.reserveCount === true
  );
}

interface TabClassOptions {
  fit: boolean;
  dense: boolean;
  snug: boolean;
  grid: boolean;
}

function triggerClassName(tab: PrimaryTabDef, { fit, dense, snug, grid }: TabClassOptions): string {
  return cn(
    'inline-flex min-h-[48px] items-center justify-center gap-1.5 text-xs font-medium',
    fit
      ? 'relative min-w-min flex-1 max-sm:flex-[1_0_2.75rem] flex-wrap content-center gap-x-0 gap-y-0 px-0.5 max-[359px]:px-0 py-1.5 lg:min-w-max lg:flex-none lg:flex-nowrap lg:gap-1.5 lg:px-4 lg:py-2 lg:text-sm'
      : cn(
          'min-w-[92px] flex-none px-2 py-2 sm:min-w-max sm:text-sm',
          dense ? 'sm:px-2.5' : 'sm:px-4'
        ),
    fit && hasCornerCount(tab) && FIT_COUNTED_TAB,
    fit && FIT_NARROW_TAB,
    fit && snug && FIT_SNUG_TAB,
    fit && grid && FIT_GRID_TAB,
    fit && grid && hasCornerCount(tab) && FIT_GRID_COUNTED_TAB,
    'text-muted-foreground border-b-2 border-transparent rounded-none bg-transparent',
    'aria-selected:text-primary aria-selected:border-primary',
    'hover:text-foreground transition-colors',
    fit ? 'lg:whitespace-nowrap' : 'whitespace-nowrap'
  );
}

/** A tab's icon, label, lock and counts. `measureCount` replaces the count with a wide stand-in. */
function TabContent({
  tab,
  fit,
  snug,
  grid,
  measureCount,
}: {
  tab: PrimaryTabDef;
  fit: boolean;
  snug: boolean;
  grid: boolean;
  measureCount?: boolean;
}) {
  const icon = tab.icon;
  return (
    <>
      {icon &&
        (fit ? (
          // Phones (below `sm`): one line of text, no icon (MYK9-2969).
          <span data-tab-icon="" className="inline-flex max-sm:hidden">
            {React.isValidElement(icon)
              ? icon
              : React.createElement(icon as LucideIcon, { className: 'h-4 w-4' })}
          </span>
        ) : React.isValidElement(icon) ? (
          icon
        ) : (
          React.createElement(icon as LucideIcon, { className: 'h-4 w-4' })
        ))}
      {/* In fit mode below `lg` the label wraps onto its own line under the icon and
          counts (`order-last w-full`); the DOM order, and so the accessible name, stays
          label first. */}
      <span
        className={
          fit
            ? cn(
                'order-last w-full whitespace-normal [overflow-wrap:normal] [word-break:normal] hyphens-none text-center leading-tight lg:order-none lg:w-auto lg:truncate lg:whitespace-nowrap lg:leading-[inherit]',
                FIT_NARROW_LABEL,
                snug && FIT_SNUG_LABEL,
                grid && FIT_GRID_LABEL,
                // The copy measures whole words, even where the real label may break one.
                measureCount && '![overflow-wrap:normal]'
              )
            : 'truncate'
        }
      >
        {tab.label}
      </span>
      {tab.locked && <Lock className="ml-0.5 h-3 w-3 opacity-40" aria-label="Premium feature" />}
      {/* In the grid the count always takes its own line under the label, so the cell's height
          never depends on how wide the count is. */}
      {/* Below `lg` only: in the desktop row it would squeeze the label (MYK9-3589). */}
      {fit && grid && hasCornerCount(tab) && (
        <span aria-hidden="true" className="h-0 basis-full lg:hidden" />
      )}
      {(tab.count !== undefined || (measureCount && tab.reserveCount)) && (
        <Badge
          variant="secondary"
          className={cn(
            'ml-1 px-1.5 py-0 text-xs min-w-[20px] justify-center',
            fit && FIT_CORNER_BADGE,
            fit && grid && FIT_GRID_COUNT
          )}
        >
          {/* The stand-in is as wide as a count gets, so a count arriving never changes the layout. */}
          {measureCount ? '99+' : tab.count}
        </Badge>
      )}
      {/* No count yet on a tab that keeps its room: an invisible stand-in holds the count's place. */}
      {!measureCount && tab.count === undefined && tab.reserveCount && fit && (
        <Badge
          variant="secondary"
          aria-hidden="true"
          data-testid="tab-count-placeholder"
          className={cn(
            'invisible ml-1 px-1.5 py-0 text-xs min-w-[20px] justify-center',
            FIT_CORNER_BADGE,
            grid && FIT_GRID_COUNT
          )}
        >
          0
        </Badge>
      )}
      {tab.badge != null && tab.badge > 0 && (
        <span
          className={cn(
            'ml-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1 text-xs font-bold text-white',
            fit && FIT_CORNER_BADGE,
            fit && grid && FIT_GRID_INLINE_COUNT
          )}
        >
          {measureCount ? 99 : tab.badge}
        </span>
      )}
    </>
  );
}

/**
 * An invisible copy of the tabs at their narrowest whole-word width, for `useFitTabLayout`:
 * the first group as they sit in the single row (with `snug`), the second as grid cells.
 */
function FitTabMirror({
  tabs,
  dense,
  snug,
  mirrorRef,
}: {
  tabs: PrimaryTabDef[];
  dense: boolean;
  snug: boolean;
  mirrorRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={mirrorRef}
      aria-hidden="true"
      className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden"
    >
      {[false, true].map(grid => (
        <div key={String(grid)} className="flex">
          {tabs.map(tab => (
            <div
              key={tab.id}
              className={cn(
                triggerClassName(tab, { fit: true, dense, snug: snug && !grid, grid }),
                '!w-min !flex-none'
              )}
            >
              <TabContent tab={tab} fit snug={snug && !grid} grid={grid} measureCount />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function PrimaryTabs({
  tabs,
  value,
  onValueChange,
  children,
  resetKey,
  className,
  stripClassName,
  hideWhenSingle = false,
  ariaLabel,
  fit = false,
  dense = false,
  snug = false,
  wrapRows = false,
}: PrimaryTabsProps) {
  const prevResetKey = useRef(resetKey);
  const measuring = fit && wrapRows;
  const { stripRef, mirrorRef, layout } = useFitTabLayout(
    measuring,
    // Re-measure when what the copy shows changes; widths and text size are observed.
    tabs.map(tab => `${tab.id}:${tab.label}:${hasCornerCount(tab)}`).join('|')
  );
  const grid = measuring && layout !== 'row';
  // In the grid each cell is its column's width, so the snug single-row rules stand down.
  const rowSnug = snug && !grid;

  useEffect(() => {
    if (prevResetKey.current !== resetKey && tabs.length > 0) {
      onValueChange(tabs[0].id);
    }
    prevResetKey.current = resetKey;
  }, [resetKey, tabs, onValueChange]);

  // Only spread className when defined to satisfy exactOptionalPropertyTypes
  const classNameProps = className !== undefined ? { className } : {};

  return (
    <Tabs value={value} onValueChange={onValueChange} {...classNameProps}>
      <div
        ref={measuring ? stripRef : undefined}
        className={cn('relative max-w-full', stripClassName)}
        hidden={hideWhenSingle && tabs.length <= 1}
        {...(measuring ? { 'data-tab-layout': layout } : {})}
      >
        {measuring && <FitTabMirror tabs={tabs} dense={dense} snug={snug} mirrorRef={mirrorRef} />}
        {/* scroll-shadow-x — a content-aware overflow cue (only shows a fade on an edge while there
            is more to scroll toward, and disappears once that edge is
            reached). Replaces a static right-edge gradient that stayed
            visible even when the strip fit entirely on screen, and pairs
            with min-width-per-trigger below so labels scroll instead of
            crushing illegibly at phone widths (390px). */}
        <TabsList
          {...(ariaLabel !== undefined ? { 'aria-label': ariaLabel } : {})}
          className={cn(
            'flex w-full max-w-full border-b border-border bg-transparent p-0 gap-0',
            // Fit mode only changes the strip below `lg`; from `lg` it is the scrolling strip.
            fit
              ? cn(
                  'items-stretch lg:items-center lg:overflow-x-auto lg:hide-scrollbar lg:scroll-shadow-x',
                  rowSnug && FIT_SNUG_LIST,
                  grid && FIT_GRID_LIST[layout as Exclude<FitTabLayout, 'row'>]
                )
              : 'overflow-x-auto hide-scrollbar scroll-shadow-x'
          )}
        >
          {tabs.map(tab => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              {...(tab.tourId !== undefined ? { 'data-tour': tab.tourId } : {})}
              {...(tab.ariaLabel !== undefined ? { 'aria-label': tab.ariaLabel } : {})}
              className={triggerClassName(tab, { fit, dense, snug: rowSnug, grid })}
            >
              <TabContent tab={tab} fit={fit} snug={rowSnug} grid={grid} />
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {children}
    </Tabs>
  );
}

// Re-export TabsContent for convenience
export { TabsContent, TabsContent as PrimaryTabsContent } from '@/components/ui/tabs';
