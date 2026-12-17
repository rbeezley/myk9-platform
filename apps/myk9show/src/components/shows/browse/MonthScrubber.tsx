import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Show } from '@/types/show-types';
import {
  ALL_MONTHS_KEY,
  buildMonthTiles,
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
}

const DOT_CLASS: Record<MonthDot, string> = {
  open: 'bg-success',
  closing: 'bg-warning',
  muted: 'bg-muted-foreground',
};

function tileAriaLabel(tile: MonthTile): string {
  if (tile.key === ALL_MONTHS_KEY) return `All upcoming, ${tile.count} shows`;
  const month = new Date(`${tile.key}-01T00:00:00`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
  return `${month}, ${tile.count} ${tile.count === 1 ? 'show' : 'shows'}`;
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

export function MonthScrubber({ shows, value, onChange, className }: MonthScrubberProps) {
  const tiles = useMemo(() => buildMonthTiles(shows, new Date(), value), [shows, value]);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const currentKey = useMemo(() => currentMonthKey(), []);
  // A visible "later months" arrow on phones while the strip hides more to the right: the soft
  // edge fade alone is easy to miss (MYK9-3180, C19).
  const [moreToRight, setMoreToRight] = useState(false);
  const updateMore = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    setMoreToRight(strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 4);
  }, []);

  // Land with the selected tile in view. With All upcoming selected, the strip opens on the
  // current month instead of on the oldest past month (MYK9-2989). All upcoming sits outside
  // the scrolling strip, so a month can never slide under it (MYK9-3116).
  useEffect(() => {
    const strip = stripRef.current;
    const current = currentRef.current;
    if (value === ALL_MONTHS_KEY && strip && current) {
      strip.scrollLeft = Math.max(0, current.offsetLeft);
    } else {
      // Guarded: jsdom has no scrollIntoView.
      selectedRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [value]);

  useEffect(() => {
    updateMore();
  }, [value, tiles, updateMore]);

  // Rotating a phone changes the strip's width without a scroll or a selection change.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      updateMore();
      // Only a width change gets here (not scrolling): keep the chosen month on screen.
      if (value !== ALL_MONTHS_KEY) {
        selectedRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    });
    observer.observe(strip);
    return () => observer.disconnect();
  }, [updateMore, value]);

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
        aria-label={tileAriaLabel(tile)}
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
        </span>
        {tile.key === ALL_MONTHS_KEY ? (
          <span className="hidden text-xs font-semibold text-primary sm:inline">upcoming</span>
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
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label="Filter shows by month"
      className={cn('flex gap-2', className)}
    >
      {allTile && renderTile(allTile, tiles.indexOf(allTile))}
      <div className="relative flex min-w-0 flex-1">
        <div
          ref={stripRef}
          data-testid="month-scrubber"
          onScroll={updateMore}
          className="relative flex min-w-0 flex-1 scroll-pr-12 gap-2 overflow-x-auto hide-scrollbar scroll-shadow-x py-1 -my-1"
        >
          {monthTiles.map(tile => renderTile(tile, tiles.indexOf(tile)))}
        </div>
        {/* Overlaid, never in flow: appearing or hiding it moves nothing, so no tile is pushed
            out of view and nothing needs repositioning (MYK9-3180, C19). */}
        {moreToRight && (
          <button
            type="button"
            data-testid="month-scrubber-more"
            aria-label="Show later months"
            onClick={() =>
              stripRef.current?.scrollBy?.({
                left: (stripRef.current?.clientWidth ?? 200) * 0.7,
                behavior: 'smooth',
              })
            }
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-xl border border-primary bg-card text-primary shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

export default MonthScrubber;
