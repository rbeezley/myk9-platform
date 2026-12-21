import React, { useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

export interface PrimaryTabDef {
  id: string;
  label: string;
  icon?: LucideIcon | React.ReactElement;
  /** Neutral count badge shown after the label. A string carries a floor such as "3+" or "?". */
  count?: number | string;
  /** Alert-style numeric badge (amber circle) — for unread/attention counts. */
  badge?: number;
  /** Shows a small lock icon after the label — for premium-gated tabs. */
  locked?: boolean;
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
}

/** Fit mode below `sm`: a count rides the tab's top corner so the label keeps its one line. */
const FIT_CORNER_BADGE =
  'max-sm:absolute max-sm:right-0.5 max-sm:top-0.5 max-sm:ml-0 max-sm:h-4 max-sm:min-w-0 max-sm:px-1 max-sm:text-[10px] max-sm:leading-none';

/** A tab that carries a corner count leaves the count's own band free above the label (MYK9-3104). */
const FIT_COUNTED_TAB = 'max-sm:pt-5';
// MYK9-3310: six whole-word tabs need 309px (measured with the six show tabs); below that the
// strip falls back to shrinking tabs that may break a word, so a 260px phone at 150% zoom never
// scrolls sideways. A pattern for very narrow screens and enlarged text (a scroll strip, a menu)
// awaits an owner decision. The literal `309px` appears in both classes: Tailwind needs it spelled out.
const FIT_NARROW_TAB = 'max-[309px]:min-w-0 max-[309px]:flex-auto';
const FIT_NARROW_LABEL = 'max-[309px]:[overflow-wrap:anywhere]';
// `snug`, 310 to 359 px: six whole-word labels fill the strip exactly, so the longest neighbours touched
// ("ReportsDetails"). One step smaller text leaves room between words (owner, 2026-12-21). In em,
// so enlarged text still scales it.
const FIT_SNUG_LABEL = 'max-[359px]:min-[310px]:text-[0.93em]';
// ...and in that range each tab is its own width (44px at least) with the spare room around the
// tabs, not inside the short ones, so the long labels get a gap too and the end labels keep a
// margin from the screen edge (the strip runs full-bleed below 360px).
const FIT_SNUG_TAB =
  'max-[359px]:min-[310px]:flex-none max-[359px]:min-[310px]:w-min max-[359px]:min-[310px]:min-w-11';
const FIT_SNUG_LIST = 'max-[359px]:min-[310px]:justify-around';

function hasCornerCount(tab: PrimaryTabDef): boolean {
  return tab.count !== undefined || (tab.badge != null && tab.badge > 0);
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
}: PrimaryTabsProps) {
  const prevResetKey = useRef(resetKey);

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
        className={cn('relative max-w-full', stripClassName)}
        hidden={hideWhenSingle && tabs.length <= 1}
      >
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
                  snug && FIT_SNUG_LIST
                )
              : 'overflow-x-auto hide-scrollbar scroll-shadow-x'
          )}
        >
          {tabs.map(tab => {
            const icon = tab.icon;
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className={cn(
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
                  'text-muted-foreground border-b-2 border-transparent rounded-none bg-transparent',
                  'aria-selected:text-primary aria-selected:border-primary',
                  'hover:text-foreground transition-colors',
                  fit ? 'lg:whitespace-nowrap' : 'whitespace-nowrap'
                )}
              >
                {icon &&
                  (fit ? (
                    // Phones (below `sm`): one line of text, no icon (MYK9-2969).
                    <span className="inline-flex max-sm:hidden">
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
                          snug && FIT_SNUG_LABEL
                        )
                      : 'truncate'
                  }
                >
                  {tab.label}
                </span>
                {tab.locked && (
                  <Lock className="ml-0.5 h-3 w-3 opacity-40" aria-label="Premium feature" />
                )}
                {tab.count !== undefined && (
                  <Badge
                    variant="secondary"
                    className={cn(
                      'ml-1 px-1.5 py-0 text-xs min-w-[20px] justify-center',
                      fit && FIT_CORNER_BADGE
                    )}
                  >
                    {tab.count}
                  </Badge>
                )}
                {tab.badge != null && tab.badge > 0 && (
                  <span
                    className={cn(
                      'ml-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1 text-xs font-bold text-white',
                      fit && FIT_CORNER_BADGE
                    )}
                  >
                    {tab.badge}
                  </span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>
      {children}
    </Tabs>
  );
}

// Re-export TabsContent for convenience
export { TabsContent, TabsContent as PrimaryTabsContent } from '@/components/ui/tabs';
