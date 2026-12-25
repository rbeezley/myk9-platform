import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { pluralize } from '@/utils/pluralize';
import type { Show } from '@/types/show-types';
import {
  ALL_MONTHS_KEY,
  buildMonthTiles,
  type MonthAllScope,
  type MonthDot,
  type MonthTile,
} from './monthScrubber.helpers';

interface MonthScrubberProps {
  /** The shows the current tab can see, before any month filter. */
  shows: Show[];
  /** `'all'` or a `YYYY-MM` month key. */
  value: string;
  onChange: (key: string) => void;
  className?: string;
  /**
   * Managers' page (MYK9-3562): every tile says what its number counts ("2 shows"), and the All
   * tile says whether it holds upcoming shows or all of them. Absent: the number stands alone.
   */
  countScope?: MonthAllScope;
}

const DOT_CLASS: Record<MonthDot, string> = {
  open: 'bg-success',
  closing: 'bg-warning',
  muted: 'bg-muted-foreground',
};

function tileAriaLabel(tile: MonthTile, allScope: MonthAllScope = 'upcoming'): string {
  if (tile.key === ALL_MONTHS_KEY) {
    const set = allScope === 'all' ? 'All' : 'All upcoming';
    return `${set}, ${tile.count} ${pluralize(tile.count, 'show')}`;
  }
  const month = new Date(`${tile.key}-01T00:00:00`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
  return `${month}, ${tile.count} ${pluralize(tile.count, 'show')}`;
}

/**
 * MonthScrubber — a horizontal strip of month tiles above the show list.
 *
 * Answers "when can I go?" without leaving the list: each tile carries its
 * count and one dot per show coloured by entry status, so a visitor sees where
 * the open entries are before clicking. Past months sit dimmed to the left, so
 * the strip also replaces the old Past Shows tab (MYK9-427).
 */
function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Scroll the strip so `tile` is in view and a whole tile starts the left edge. When the strip
 * cannot scroll as far as `tile` (a wide screen near the end of the strip), it settles on the
 * last whole tile it can start on instead of stopping partway through one, which left stray
 * letters of the previous month beside All (MYK9-3299). If snapping back would push `tile`
 * past the right edge, `tile` wins and the strip scrolls to its end.
 */
function startStripAt(strip: HTMLElement, tile: HTMLElement) {
  const maxScroll = strip.scrollWidth - strip.clientWidth;
  const goal = maxScroll > 0 ? Math.min(tile.offsetLeft, maxScroll) : tile.offsetLeft;
  let left = 0;
  for (const child of Array.from(strip.children)) {
    const childLeft = (child as HTMLElement).offsetLeft;
    if (childLeft <= goal + 0.5) left = Math.max(left, childLeft);
  }
  const tileRight = tile.offsetLeft + tile.offsetWidth;
  strip.scrollLeft = tileRight > left + strip.clientWidth + 0.5 ? goal : left;
}

export function MonthScrubber({
  shows,
  value,
  onChange,
  className,
  countScope,
}: MonthScrubberProps) {
  const tiles = useMemo(
    () => buildMonthTiles(shows, new Date(), value, countScope),
    [shows, value, countScope]
  );
  const selectedRef = useRef<HTMLButtonElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const currentKey = useMemo(() => currentMonthKey(), []);

  // Once the visitor scrolls the strip themselves, later layout changes leave it where they put it.
  const userScrolledRef = useRef(false);

  // Land with the selected tile in view. With All upcoming selected, the strip opens on the
  // current month instead of on the oldest past month (MYK9-2989). All upcoming sits outside
  // the scrolling strip, so a month can never slide under it (MYK9-3116).
  const alignStrip = useCallback(() => {
    if (userScrolledRef.current) return;
    const strip = stripRef.current;
    if (!strip) return;
    if (value === ALL_MONTHS_KEY) {
      const current = currentRef.current;
      if (current) startStripAt(strip, current);
      return;
    }
    // A selected month already fully in view stays put. One out of view starts the strip, so
    // the left edge is a whole tile. Only the strip scrolls, never the page: this also runs
    // when the layout settles, after the visitor may have scrolled down the list.
    const selected = selectedRef.current;
    if (!selected || !strip.contains(selected)) return;
    const left = selected.offsetLeft;
    const right = left + selected.offsetWidth;
    if (left < strip.scrollLeft || right > strip.scrollLeft + strip.clientWidth) {
      startStripAt(strip, selected);
    }
  }, [value]);

  // A new selection is a fresh landing: align to it even after an earlier swipe.
  useEffect(() => {
    userScrolledRef.current = false;
  }, [value]);

  // Tile widths settle after the first paint: counts arrive with the shows, the web font
  // swaps in, and the strip resizes with the layout. Each change moves the current month,
  // so a scroll position taken once left part of the previous month showing beside All
  // (MYK9-3299). Re-align on each change until the visitor scrolls the strip.
  useEffect(() => {
    alignStrip();
  }, [alignStrip, tiles]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let cancelled = false;
    const markUserScroll = () => {
      userScrolledRef.current = true;
    };
    const realign = () => {
      if (!cancelled) alignStrip();
    };
    const userEvents = ['pointerdown', 'touchstart', 'wheel'] as const;
    userEvents.forEach(type => strip.addEventListener(type, markUserScroll, { passive: true }));
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(realign);
    observer?.observe(strip);
    strip.querySelectorAll('button').forEach(tile => observer?.observe(tile));
    void document.fonts?.ready.then(realign);
    return () => {
      cancelled = true;
      userEvents.forEach(type => strip.removeEventListener(type, markUserScroll));
      observer?.disconnect();
    };
  }, [alignStrip, tiles]);

  // Roving arrow keys, as a radio group expects: the strip is one tab stop
  // and Left/Right move the selection.
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = tiles[(index + delta + tiles.length) % tiles.length];
    if (!next) return;
    onChange(next.key);
    const buttons = groupRef.current?.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
    buttons?.[(index + delta + tiles.length) % tiles.length]?.focus();
  };

  const renderTile = (tile: MonthTile, index: number) => {
    const selected = tile.key === value;
    return (
      <button
        key={tile.key}
        ref={el => {
          if (selected) selectedRef.current = el;
          if (tile.key === currentKey) currentRef.current = el;
        }}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={tileAriaLabel(tile, countScope)}
        data-past={tile.isPast ? 'true' : undefined}
        tabIndex={selected ? 0 : -1}
        onClick={() => onChange(tile.key)}
        onKeyDown={event => handleKeyDown(event, index)}
        className={cn(
          // Phone: one 44 px line (label and count side by side); sm and up keeps the tall tile.
          'flex min-h-11 flex-none flex-row items-center justify-center gap-1.5 rounded-xl border bg-card px-3 py-1 text-foreground shadow-card transition-[transform,box-shadow] duration-150',
          'sm:min-h-[64px] sm:min-w-[76px] sm:flex-col sm:gap-1 sm:py-2',
          'hover:-translate-y-px hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          selected ? 'border-primary ring-1 ring-primary' : 'border-border',
          // Past months read as past by a dashed border and muted count, never
          // by opacity: opacity took the year label to 3.09:1 (a11y smoke).
          tile.isPast && !selected && 'border-dashed'
        )}
      >
        <span
          className={cn(
            'text-xs font-bold tracking-[0.06em]',
            selected ? 'text-primary' : 'text-muted-foreground'
          )}
        >
          {tile.label}
          {tile.year !== null && tile.key !== ALL_MONTHS_KEY && (
            <span className="ml-1 font-semibold tracking-normal">
              {'\u2019'}
              {String(tile.year).slice(2)}
            </span>
          )}
        </span>
        <span
          className={cn(
            'text-base font-extrabold leading-none sm:text-lg',
            tile.isPast && !selected && 'text-muted-foreground'
          )}
        >
          {tile.count}
          {countScope && tile.key !== ALL_MONTHS_KEY && (
            <span className="ml-1 text-xs font-medium text-muted-foreground">
              {pluralize(tile.count, 'show')}
            </span>
          )}
        </span>
        {tile.key === ALL_MONTHS_KEY ? (
          <span
            className={cn('text-xs font-semibold text-primary sm:inline', !countScope && 'hidden')}
          >
            {countScope === 'all' ? pluralize(tile.count, 'show') : 'upcoming'}
          </span>
        ) : (
          <span className="hidden h-1.5 gap-[3px] sm:flex" aria-hidden="true">
            {tile.dots.map((dot, i) => (
              <i key={i} className={cn('h-1.5 w-1.5 rounded-full', DOT_CLASS[dot])} />
            ))}
          </span>
        )}
      </button>
    );
  };

  const allTile = tiles.find(tile => tile.key === ALL_MONTHS_KEY);
  const monthTiles = tiles.filter(tile => tile.key !== ALL_MONTHS_KEY);

  return (
    <div className={className}>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-label="Filter shows by month"
        className="flex gap-2"
      >
        {allTile && renderTile(allTile, tiles.indexOf(allTile))}
        <div
          ref={stripRef}
          data-testid="month-scrubber"
          className="relative flex min-w-0 flex-1 gap-2 overflow-x-auto hide-scrollbar scroll-shadow-x py-1 -my-1"
        >
          {monthTiles.map(tile => renderTile(tile, tiles.indexOf(tile)))}
        </div>
      </div>
      {/* Phone only: the strip scrolls sideways and later months sit off-screen (MYK9-3180). */}
      <p className="mt-1.5 text-xs text-muted-foreground sm:hidden">Swipe for later months</p>
    </div>
  );
}

export default MonthScrubber;
