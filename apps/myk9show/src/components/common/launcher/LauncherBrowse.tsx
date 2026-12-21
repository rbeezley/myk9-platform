import { useEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { ChevronDown } from 'lucide-react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import type { LauncherLayout } from '@/features/command-menu/launcherModel';
import { LauncherRow } from './LauncherRow';
import { keepActivationKeys } from './keepActivationKeys';
import type { LauncherGroupData } from './launcherTypes';

/** cmdk's heading element, at the 14px caption step (docs/INTENT.md: nothing below 14px). */
export const LAUNCHER_HEADING_CLASS =
  '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

/** Literal classes, so Tailwind sees each one. Index is the column count. */
const GRID_COLUMNS = ['', 'sm:grid-cols-1', 'sm:grid-cols-2', 'sm:grid-cols-3'] as const;

/** One headed group of rows: a browse column's group, or a typed result's (MYK9-2764). */
export function LauncherGroup({
  group,
  testIdPrefix = 'header-action-group',
  show,
}: {
  group: LauncherGroupData;
  testIdPrefix?: string;
  /**
   * The open show, named above this group's heading: a typed result's first group of the show's own
   * rows (MYK9-3316). It is part of the heading, so scrolling to the group keeps it in view.
   */
  show?: { name: string; dates?: string | undefined } | undefined;
}) {
  return (
    <Command.Group
      heading={
        show ? (
          <>
            <span
              className="mb-1 flex items-baseline gap-2 border-b border-border pb-1 text-sm font-semibold text-foreground"
              data-testid="launcher-result-show-name"
            >
              <span className="min-w-0 truncate" title={show.name}>
                {show.name}
              </span>
              {show.dates && (
                <span className="shrink-0 font-normal text-muted-foreground">{show.dates}</span>
              )}
            </span>
            <span className="block">{group.heading}</span>
          </>
        ) : (
          group.heading
        )
      }
      className={LAUNCHER_HEADING_CLASS}
      data-testid={`${testIdPrefix}-${group.id}`}
    >
      {group.rows.map(row => (
        <LauncherRow key={row.id} row={row} />
      ))}
    </Command.Group>
  );
}

/** Below sm the sheet is a phone's: a show's six groups fold, so the sheet is short enough to scan. */
const PHONE_QUERY = '(max-width: 639px)';
/** More groups than this fold on a phone; a trial page's two or three stay open. */
const FOLD_FROM_GROUPS = 4;

/** The custom property the sheet's scroll area reads for the height the pinned close block covers (named literally in the Tailwind classes that read it). */
const CLOSE_HEIGHT_VAR = '--launcher-close-h';

/**
 * Keeps the phone's pinned close block from hiding the row the arrow keys select. The block is
 * sticky at the bottom of the scrolling list, so the browser's scroll-into-view (cmdk's, ours)
 * counts that strip as free space. Publishing its real height on the scroll area lets the list's
 * scroll padding reserve it. Removed again when the block goes.
 */
function useReserveCloseHeight(present: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const block = ref.current;
    const scroller = block?.closest<HTMLElement>('[cmdk-list]');
    if (!present || !block || !scroller) return;
    // The block pins above the list's bottom padding, so the covered strip is both.
    const publish = () => {
      const gap = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      scroller.style.setProperty(CLOSE_HEIGHT_VAR, `${block.offsetHeight + gap}px`);
    };
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(block);
    return () => {
      observer?.disconnect();
      scroller.style.removeProperty(CLOSE_HEIGHT_VAR);
    };
  }, [present]);
  return ref;
}

/**
 * One group on a phone sheet: its heading is a 44px button that folds the rows. A folded group
 * renders no rows, so the arrow keys and the list never land on a hidden one. The heading is
 * outside the cmdk group because cmdk hides its own heading from assistive technology.
 */
function FoldableGroup({
  group,
  open,
  onToggle,
}: {
  group: LauncherGroupData;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div data-testid={`header-action-fold-${group.id}`}>
      <button
        type="button"
        onClick={onToggle}
        onKeyDown={keepActivationKeys}
        aria-expanded={open}
        aria-controls={`launcher-fold-${group.id}`}
        className="flex min-h-11 w-full items-center justify-between rounded-md px-2 text-left text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span>{group.heading}</span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      <div id={`launcher-fold-${group.id}`} hidden={!open}>
        {open && (
          // The heading names the group for assistive technology, as a desktop group's does.
          <Command.Group
            heading={<span className="sr-only">{group.heading}</span>}
            data-testid={`header-action-group-${group.id}`}
          >
            {group.rows.map(row => (
              <LauncherRow key={row.id} row={row} />
            ))}
          </Command.Group>
        )}
      </div>
    </div>
  );
}

/**
 * The show these rows act on, named above the list (not inside it, MYK9-3120) so scrolled rows
 * never show through its padding: a secretary with two shows knows which one she is acting on.
 * The dates sit beside the name so two shows of one club are never mistaken (MYK9-3056).
 */
export function LauncherShowBar({
  showName,
  showDates,
}: {
  showName: string;
  showDates?: string | undefined;
}) {
  return (
    <p
      className="flex items-baseline gap-2 border-b border-border bg-background px-4 py-1.5 text-sm font-semibold text-foreground"
      data-testid="launcher-show-name"
    >
      {/* The name truncates; the dates never clip, so two shows stay told apart. */}
      <span className="min-w-0 truncate" title={showName}>
        {showName}
      </span>
      {showDates && <span className="shrink-0 font-normal text-muted-foreground">{showDates}</span>}
    </p>
  );
}

/**
 * My Tools (MYK9-3255): the tools she starred, above the usual groups and never folded, in a quiet
 * tinted strip that runs across the columns. Each row is a copy of its catalogue row (its own cmdk
 * value), so the original stays where she knows it.
 */
function MyToolsStrip({ group, columns }: { group: LauncherGroupData; columns: number }) {
  return (
    <Command.Group
      heading={group.heading}
      className={cn(
        LAUNCHER_HEADING_CLASS,
        'mb-2 [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-primary',
        '[&_[cmdk-group-items]]:grid [&_[cmdk-group-items]]:grid-cols-1 [&_[cmdk-group-items]]:gap-x-4',
        '[&_[cmdk-group-items]]:rounded-lg [&_[cmdk-group-items]]:border [&_[cmdk-group-items]]:border-border [&_[cmdk-group-items]]:bg-muted/40 [&_[cmdk-group-items]]:p-1',
        STRIP_COLUMNS[Math.min(columns, 3)]
      )}
      data-testid={`header-action-group-${group.id}`}
    >
      {group.rows.map(row => (
        <LauncherRow key={row.id} row={row} />
      ))}
    </Command.Group>
  );
}

/** Literal classes for the strip's grid, so Tailwind sees each one. Index is the column count. */
const STRIP_COLUMNS = [
  '',
  '',
  'sm:[&_[cmdk-group-items]]:grid-cols-2',
  'sm:[&_[cmdk-group-items]]:grid-cols-3',
] as const;

/**
 * The view before typing: the page's groups in columns that follow the content, then Create new.
 * On a desktop Create new is a quiet bar along the bottom; on a phone its rows end the sheet.
 */
export function LauncherBrowse({
  layout,
  tip,
}: {
  layout: LauncherLayout<LauncherGroupData>;
  /** A one-line hint above the groups (My Tools' first-use tip), when there is one. */
  tip?: string | undefined;
}) {
  const { columns, create, close, pinned } = layout;
  const isPhone = useMediaQuery(PHONE_QUERY);
  const closeRef = useReserveCloseHeight(close !== null);
  const flat = columns.flat();
  const folds = isPhone && flat.length >= FOLD_FROM_GROUPS;
  // The first group starts open; the rest wait to be asked for. Only the viewer's own choices are
  // kept, so groups that arrive after the sheet opens (access still resolving) follow the default.
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const isOpen = (id: string) => chosen.get(id) ?? id === flat[0]?.id;
  const toggle = (id: string) =>
    setChosen(current => new Map(current).set(id, !(current.get(id) ?? id === flat[0]?.id)));
  return (
    <>
      {tip && (
        <p className="px-2 pb-1 pt-1 text-sm text-muted-foreground" data-testid="launcher-tip">
          {tip}
        </p>
      )}
      {pinned && <MyToolsStrip group={pinned} columns={folds ? 1 : columns.length} />}
      {folds ? (
        <div data-testid="launcher-columns" data-columns={1} className="space-y-1">
          {flat.map(group => (
            <FoldableGroup
              key={group.id}
              group={group}
              open={isOpen(group.id)}
              onToggle={() => toggle(group.id)}
            />
          ))}
        </div>
      ) : (
        columns.length > 0 && (
          <div
            className={cn('grid grid-cols-1 gap-x-4 gap-y-2', GRID_COLUMNS[columns.length])}
            data-testid="launcher-columns"
            data-columns={columns.length}
          >
            {columns.map(column => (
              <div key={column.map(group => group.id).join('|')} className="min-w-0">
                {column.map(group => (
                  <LauncherGroup key={group.id} group={group} />
                ))}
              </div>
            ))}
          </div>
        )
      )}
      {close && (
        // Its own block, never a row among the routine tools; on a phone it stays in reach.
        <Command.Group
          ref={closeRef}
          heading={close.heading}
          className={cn(
            LAUNCHER_HEADING_CLASS,
            'mt-2 border-t border-border pt-1 max-sm:sticky max-sm:bottom-0 max-sm:bg-background',
            // It sits inside the strip the list reserves, so selecting it must not scroll for it.
            'max-sm:[&_[cmdk-item]]:scroll-mb-[calc(-1*var(--launcher-close-h,0px))]'
          )}
          data-testid={`header-action-group-${close.id}`}
        >
          {close.rows.map(row => (
            <LauncherRow key={row.id} row={row} />
          ))}
        </Command.Group>
      )}
      {create && (
        <Command.Group
          heading={create.heading}
          className={cn(
            LAUNCHER_HEADING_CLASS,
            columns.length > 0 && 'mt-2 border-t border-border pt-1',
            // The bar: heading and items on one wrapping line from sm up.
            'sm:[&_[cmdk-group-items]]:flex sm:[&_[cmdk-group-items]]:flex-wrap sm:[&_[cmdk-group-items]]:gap-1'
          )}
          data-testid={`header-action-group-${create.id}`}
        >
          {create.rows.map(row => (
            <LauncherRow key={row.id} row={row} inline />
          ))}
        </Command.Group>
      )}
    </>
  );
}
