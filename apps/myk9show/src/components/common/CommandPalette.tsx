import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Command } from 'cmdk';
import { Search, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { cn } from '@/lib/utils';
import { launcherArrowTarget, launcherLayout } from '@/features/command-menu/launcherModel';
import { useLauncherRows } from './launcher/useLauncherRows';
import { LauncherBrowse, LAUNCHER_HEADING_CLASS } from './launcher/LauncherBrowse';
import { LauncherRow } from './launcher/LauncherRow';
import { useSheetDragDismiss } from './launcher/useSheetDragDismiss';

/**
 * How the launcher opens (MYK9-2754): `search` puts the cursor in the search field (the header's
 * Search box and Ctrl K / ⌘K); `browse` opens on the current page's actions (the Actions button).
 */
export type LauncherMode = 'search' | 'browse';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: LauncherMode;
  /** Opens the keyboard-shortcuts overlay. When provided, the footer renders
   * an "All shortcuts" button (pointer-primary — the `?` shortcut is
   * suppressed while the palette's input is focused, so a button is the
   * honest affordance here). When absent, the footer segment is hidden. */
  onShowShortcuts?: () => void;
}

/** Literal classes, so Tailwind sees each one. Index is the column count. */
const DESKTOP_WIDTH = ['sm:max-w-md', 'sm:max-w-md', 'sm:max-w-3xl', 'sm:max-w-5xl'] as const;

/**
 * The one launcher (MYK9-2754): the header's Actions button, its Search box and Ctrl K all open
 * this panel; the old Actions dropdown is gone. Before typing it lists the page's actions from the
 * action registry in columns that follow the content, with Create new along the bottom. Typing
 * collapses the columns into one ranked list: actions, then places, then dogs, people, shows and
 * clubs. Everything it lists is already on the device, so it opens and filters offline.
 *
 * On a phone it is a bottom sheet in one column, with a drag handle. The × always closes; Esc
 * clears a typed query first, then closes.
 */
export function CommandPalette({
  open,
  onOpenChange,
  mode = 'search',
  onShowShortcuts,
}: CommandPaletteProps) {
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
  const { groups, results } = useLauncherRows(search, onOpenChange);
  const layout = useMemo(() => launcherLayout(groups, group => group.rows.length), [groups]);
  const typing = search.trim() !== '';
  const drag = useSheetDragDismiss(close);

  // What the arrow keys can land on: rows that can be chosen, by column.
  const selectable = (rows: { id: string; select?: unknown }[]) =>
    rows.filter(row => row.select).map(row => row.id);
  const columnValues = useMemo(
    () => layout.columns.map(column => selectable(column.flatMap(group => group.rows))),
    [layout]
  );
  const createValues = useMemo(() => selectable(layout.create?.rows ?? []), [layout]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && search) {
      // Stops here, before the dialog's own Escape (a document listener) closes the launcher.
      event.preventDefault();
      event.stopPropagation();
      setSearch('');
      inputRef.current?.focus();
      return;
    }
    if (!typing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const next = launcherArrowTarget(
        columnValues,
        createValues,
        selected,
        event.key === 'ArrowLeft' ? -1 : 1
      );
      if (next) {
        event.preventDefault();
        setSelected(next);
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
        initialFocus={mode === 'browse' ? listRef : inputRef}
        data-testid="launcher"
        data-mode={mode}
        style={drag.offset > 0 ? { transform: `translateY(${drag.offset}px)` } : undefined}
        className={cn(
          'grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden border border-border bg-background p-0',
          'max-h-[85dvh] sm:max-h-[calc(100dvh-4rem)]',
          // A phone gets a bottom sheet; from sm up it is the centred panel.
          'max-w-none max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:translate-x-0 max-sm:translate-y-0',
          'rounded-t-2xl sm:rounded-lg',
          DESKTOP_WIDTH[layout.columns.length] ?? 'sm:max-w-5xl'
        )}
      >
        <DialogTitle className="sr-only">Search and actions</DialogTitle>
        <Command
          shouldFilter={false}
          disablePointerSelection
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
            <DialogClose
              aria-label="Close"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </DialogClose>
          </div>
          <Command.List
            ref={listRef}
            tabIndex={-1}
            className="min-h-0 flex-1 overflow-y-auto bg-background p-2 outline-none"
          >
            {typing ? (
              <>
                <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
                  No results found.
                </Command.Empty>
                {results.length > 0 && (
                  <Command.Group className={LAUNCHER_HEADING_CLASS} data-testid="launcher-results">
                    {results.map(row => (
                      <LauncherRow key={row.id} row={row} />
                    ))}
                  </Command.Group>
                )}
              </>
            ) : layout.columns.length === 0 && !layout.create ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                Type to search dogs, people, shows and clubs.
              </p>
            ) : (
              <LauncherBrowse layout={layout} />
            )}
          </Command.List>

          {/* Footer with keyboard hints; a phone has no keyboard to hint at. */}
          <div className="hidden items-center gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1">
              <Kbd size="sm">↑↓←→</Kbd>
              Navigate
            </span>
            <span className="flex items-center gap-1">
              <Kbd size="sm">↵</Kbd>
              Select
            </span>
            <span className="flex items-center gap-1">
              <Kbd size="sm">esc</Kbd>
              {search ? 'Clear' : 'Close'}
            </span>
            {onShowShortcuts && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onShowShortcuts();
                }}
                className="ml-auto flex items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Kbd size="sm">?</Kbd>
                All shortcuts
              </button>
            )}
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
