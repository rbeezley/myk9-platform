import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Command } from 'cmdk';
import { Search, Star, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { isApplePlatform } from './shortcutKeyLabels';
import { cn } from '@/lib/utils';
import { launcherArrowTarget, launcherLayout } from '@/features/command-menu/launcherModel';
import { useLauncherRows } from './launcher/useLauncherRows';
import { LauncherBrowse, LauncherGroup, LauncherShowBar } from './launcher/LauncherBrowse';
import { useSheetDragDismiss } from './launcher/useSheetDragDismiss';
import { keepActivationKeys } from './launcher/keepActivationKeys';
import { useMyTools } from './launcher/useMyTools';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens the keyboard-shortcuts overlay. When provided, the footer renders
   * an "All shortcuts" button (pointer-primary — the `?` shortcut is
   * suppressed while the palette's input is focused, so a button is the
   * honest affordance here). When absent, the footer segment is hidden. */
  onShowShortcuts?: () => void;
}

/** cmdk's own item-select event: the path its Enter and clicks take to select a row. */
const CMDK_ITEM_SELECT = 'cmdk-item-select';

/** Literal classes, so Tailwind sees each one. Index is the column count. */
const DESKTOP_WIDTH = ['sm:max-w-md', 'sm:max-w-md', 'sm:max-w-3xl', 'sm:max-w-5xl'] as const;

/**
 * The one launcher (MYK9-2754, MYK9-2764): the header's one Actions trigger and Ctrl K open this
 * panel with the cursor in its search field. Before typing it lists the page's actions from the
 * action registry in columns that follow the content, with Create new along the bottom. Typing
 * collapses the columns into one ranked list that keeps its headings: rows whose label starts with
 * the query first, then actions, places (Go to), and dogs, people, shows and clubs. Everything it
 * lists is already on the device, so it opens and filters offline.
 *
 * On a phone it is a bottom sheet in one column, with a drag handle. The × always closes; Esc
 * clears a typed query first, then closes.
 */
export function CommandPalette({ open, onOpenChange, onShowShortcuts }: CommandPaletteProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Clear the query when the launcher closes, so it always reopens on the page's actions.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setSearch('');
      setSelected('');
    }
  }

  const close = () => onOpenChange(false);
  const {
    groups: rowGroups,
    results: rowResults,
    entriesStatus,
    showName,
    showDates,
    isShowToolsMenu,
  } = useLauncherRows(search, onOpenChange, open);
  // Entries still loading, or unreadable, must not read as "no match" (MYK9-2890).
  const entriesNote =
    entriesStatus === 'incomplete'
      ? 'Entries in this show could not be searched yet. They may still be loading, or you may be offline.'
      : null;
  // Set while Left or Right selects a row through cmdk, whose select event also chooses it.
  const movingOnly = useRef(false);
  const wrappedGroups = useMemo(
    () =>
      rowGroups.map(group => ({
        ...group,
        rows: group.rows.map(row => {
          const { select } = row;
          if (!select) return row;
          return {
            ...row,
            select: () => {
              if (!movingOnly.current) select();
            },
          };
        }),
      })),
    [rowGroups]
  );
  const typing = search.trim() !== '';

  // A new query restarts the list at its top, where the first result is the highlighted one. cmdk
  // scrolls the row that was highlighted BEFORE the query changed into view, which can leave the new
  // first result, and the show it belongs to, above the fold (MYK9-3316).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [search]);

  // Selects a row the way cmdk's own Up and Down do, so aria-activedescendant follows it, without
  // choosing it; then scrolls it into view (cmdk's select event leaves the scroll to the caller).
  // Returns false when no such row is on screen (filtered out, or in a folded group).
  const moveSelection = useCallback((value: string): boolean => {
    const items = listRef.current?.querySelectorAll<HTMLElement>('[cmdk-item]') ?? [];
    const item = Array.from(items).find(
      element =>
        element.getAttribute('data-value') === value &&
        element.getAttribute('aria-disabled') !== 'true'
    );
    if (!item) return false;
    movingOnly.current = true;
    try {
      item.dispatchEvent(new Event(CMDK_ITEM_SELECT));
    } finally {
      movingOnly.current = false;
    }
    item.scrollIntoView({ block: 'nearest' });
    return true;
  }, []);

  // My Tools (MYK9-3255): stars on the show's tools, the strip above the groups, one confirmation.
  const myTools = useMyTools({
    groups: wrappedGroups,
    results: rowResults,
    open,
    isShowToolsMenu,
    typing,
    selected,
    moveSelection,
  });
  const { groups, results } = myTools;
  const layout = useMemo(() => launcherLayout(groups, group => group.rows.length), [groups]);
  const drag = useSheetDragDismiss(close);

  // What the arrow keys can land on: rows that can be chosen, by column.
  const selectable = (rows: { id: string; select?: unknown }[]) =>
    rows.filter(row => row.select).map(row => row.id);
  const columnValues = useMemo(
    () => layout.columns.map(column => selectable(column.flatMap(group => group.rows))),
    [layout]
  );
  const createValues = useMemo(() => selectable(layout.create?.rows ?? []), [layout]);
  const pinnedValues = useMemo(() => selectable(layout.pinned?.rows ?? []), [layout]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const launcherModifier = isApplePlatform() ? event.metaKey : event.ctrlKey;
    if (launcherModifier && event.key.toLowerCase() === 'k') {
      // Ctrl K / ⌘K in an open launcher moves the cursor to the search field and keeps the
      // selection (cmdk would otherwise read Ctrl K as "previous row").
      event.preventDefault();
      inputRef.current?.focus();
      return;
    }
    if (event.key === 'Escape' && search) {
      // Stops here, before the dialog's own Escape (a document listener) closes the launcher.
      event.preventDefault();
      event.stopPropagation();
      setSearch('');
      inputRef.current?.focus();
      return;
    }
    // Alt+S stars or unstars the highlighted show tool (MYK9-3255). By key position, since Option+S
    // types a character on a Mac.
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyS') {
      if (myTools.button) {
        event.preventDefault();
        myTools.toggleSelected();
      }
      return;
    }
    if (!typing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const next = launcherArrowTarget(
        columnValues,
        createValues,
        selected,
        event.key === 'ArrowLeft' ? -1 : 1,
        pinnedValues
      );
      if (next) {
        event.preventDefault();
        moveSelection(next);
      }
      return;
    }
    // Browse view, focus on the list: a typed character starts a search.
    const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (printable && event.target !== inputRef.current) {
      event.preventDefault();
      setSearch(current => current + event.key);
      inputRef.current?.focus();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // Backdrop between the install banner (z-60) and the panel (z-70), so the banner dims too.
        overlayClassName="z-[65]"
        initialFocus={inputRef}
        data-testid="launcher"
        style={drag.offset > 0 ? { transform: `translateY(${drag.offset}px)` } : undefined}
        className={cn(
          'grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden border border-border bg-background p-0',
          'max-h-[85dvh] sm:max-h-[calc(100dvh-4rem)]',
          // A phone gets a bottom sheet; from sm up it is the centred panel.
          'max-w-none max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:translate-x-0 max-sm:translate-y-0',
          'rounded-t-2xl sm:rounded-lg',
          // Above the fixed install banner (z-60) so its search box and close button stay clear.
          'z-[70]',
          DESKTOP_WIDTH[layout.columns.length] ?? 'sm:max-w-5xl'
        )}
      >
        <DialogTitle className="sr-only">Search and actions</DialogTitle>
        <Command
          shouldFilter={false}
          disablePointerSelection
          // cmdk's Ctrl N/J/P/K row movement takes the Mac text-editing keys (Ctrl K deletes to the
          // end of the line); the arrows already move rows on every platform.
          vimBindings={false}
          value={selected}
          onValueChange={setSelected}
          onKeyDown={handleKeyDown}
          label="Search and actions"
          className="flex min-h-0 flex-col bg-background"
        >
          <div
            className="flex touch-none justify-center pb-1 pt-2 sm:hidden"
            data-testid="launcher-drag-handle"
            aria-hidden="true"
            {...drag.handleProps}
          >
            <span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" />
          </div>
          <div className="flex items-center gap-2 border-b border-border pl-3 pr-1">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Command.Input
              ref={inputRef}
              placeholder="Search dogs, people, shows, clubs, or type a command..."
              value={search}
              onValueChange={setSearch}
              className="flex h-12 w-full min-w-0 bg-background py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {myTools.button && (
              // The keyboard and screen reader route to starring: one Tab from search, acting on the
              // highlighted tool. A phone stars with the row's star; the button stays for a screen
              // reader there and shows when it has focus.
              <button
                type="button"
                aria-disabled={myTools.button.enabled ? undefined : 'true'}
                title={myTools.button.enabled ? undefined : 'Highlight a show tool first'}
                onKeyDown={keepActivationKeys}
                onClick={() => {
                  if (myTools.button?.enabled) myTools.toggleSelected();
                }}
                data-testid="launcher-favorite-button"
                className={cn(
                  'flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'max-sm:sr-only max-sm:focus:not-sr-only',
                  !myTools.button.enabled && 'text-muted-foreground'
                )}
              >
                <Star className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                {myTools.button.label}
              </button>
            )}
            <DialogClose
              aria-label="Close"
              onKeyDown={keepActivationKeys}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </DialogClose>
          </div>
          {!typing &&
            showName &&
            !(layout.columns.length === 0 && !layout.create && !layout.close) && (
              <LauncherShowBar showName={showName} showDates={showDates} />
            )}
          <Command.List
            ref={listRef}
            tabIndex={-1}
            // On a phone the pinned close block covers the list's foot; its height (published by
            // LauncherBrowse) is reserved so a selected row scrolls to above it.
            className="min-h-0 flex-1 overflow-y-auto bg-background p-2 pb-4 outline-none max-sm:scroll-pb-[var(--launcher-close-h,0px)]"
          >
            {/* One live region, always mounted, so the note is announced however many rows match. */}
            <p role="status" className="sr-only" data-testid="launcher-entries-status">
              {typing ? entriesNote : null}
            </p>
            {typing ? (
              <>
                <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
                  {entriesNote ? (
                    <span aria-hidden="true">{entriesNote}</span>
                  ) : (
                    'No results found.'
                  )}
                </Command.Empty>
                {results.length > 0 && (
                  <div data-testid="launcher-results">
                    {results.map((group, index) => (
                      <LauncherGroup
                        key={group.id}
                        group={group}
                        testIdPrefix="launcher-result-group"
                        // Names the open show above each run of its own results; places, records and
                        // Create new are global and sit outside a run (MYK9-3316).
                        show={
                          showName && group.showScoped && !results[index - 1]?.showScoped
                            ? { name: showName, dates: showDates }
                            : undefined
                        }
                      />
                    ))}
                  </div>
                )}
                {entriesNote && results.length > 0 && (
                  <p
                    aria-hidden="true"
                    className="px-2 py-2 text-center text-xs text-muted-foreground"
                    data-testid="launcher-entries-note"
                  >
                    {entriesNote}
                  </p>
                )}
              </>
            ) : layout.columns.length === 0 && !layout.create && !layout.close ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                Type to search dogs, people, shows and clubs.
              </p>
            ) : (
              <LauncherBrowse layout={layout} tip={myTools.tip} />
            )}
          </Command.List>

          {/* The My Tools confirmation, seen and heard; it sits below the list, over nothing. */}
          <p
            role="status"
            className={cn(
              'border-t border-border px-4 py-2 text-sm text-foreground',
              !myTools.message && 'sr-only'
            )}
            data-testid="launcher-favorite-status"
          >
            {myTools.message}
          </p>

          {/* Footer with keyboard hints; a phone has no keyboard to hint at. */}
          <div className="hidden items-center gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1">
              <Kbd size="lg">↑↓←→</Kbd>
              Navigate
            </span>
            <span className="flex items-center gap-1">
              <Kbd size="lg">↵</Kbd>
              Select
            </span>
            <span className="flex items-center gap-1">
              <Kbd size="lg">esc</Kbd>
              {search ? 'Clear' : 'Close'}
            </span>
            {myTools.button && (
              <span className="flex items-center gap-1">
                <Kbd size="lg">{isApplePlatform() ? '⌥S' : 'Alt+S'}</Kbd>
                Star or unstar
              </span>
            )}
            {onShowShortcuts && (
              <button
                type="button"
                onKeyDown={keepActivationKeys}
                onClick={() => {
                  onOpenChange(false);
                  onShowShortcuts();
                }}
                className="ml-auto flex items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Kbd size="lg">?</Kbd>
                All shortcuts
              </button>
            )}
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
