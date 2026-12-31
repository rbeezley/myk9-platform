/**
 * The Filter button (docs/plan-entries-filter-button.md): one labelled button that opens a
 * searchable menu of the page's fields, each with its values and live counts. Several values of a
 * multi-select field can be ticked; the menu stays open while you pick. `F` opens it (through the
 * app's shared `useKeyboardShortcuts`).
 *
 * Which fields exist is the page's call (`fields`); the menu shows only those. What is applied is
 * drawn elsewhere, as plain sentences (`describeAppliedFilter`).
 */

import { useMemo, useState, type Ref } from 'react';
import { Check, ListFilter } from 'lucide-react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useKeyboardShortcuts, type ShortcutDefinition } from '@/hooks/useKeyboardShortcuts';
import { cn } from '@/lib/utils';
import { appliedPickCount, isFieldLoading, toggleListValue } from './filterFieldState';
import type { ListFilterMenuField, ListFilterOption } from './types';

const ALL_ROW = '__all__';

/** Joins field and option into one unique row id; a character no key or id contains. */
const ROW_SEPARATOR = '\u001f';

const isLoading = isFieldLoading;

interface ListFilterMenuProps {
  fields: ListFilterMenuField[];
  className?: string;
  /** The Filter button, so applied-filter controls can send focus back to it after a removal. */
  triggerRef?: Ref<HTMLButtonElement>;
  /** Below `md`, open as a bottom sheet instead of a popover (Find Shows, MYK9-1490). */
  sheetOnPhone?: boolean;
  /** Draw the `F` keycap beside the button. The shortcut works either way (MYK9-3879). */
  showShortcutKey?: boolean;
}

const PHONE_QUERY = '(max-width: 767px)';

function isPicked(field: ListFilterMenuField, option: ListFilterOption): boolean {
  if (option.value === ALL_ROW) return field.kind === 'options' && field.value === null;
  return field.kind === 'multiOptions'
    ? field.values.includes(option.value)
    : field.value === option.value;
}

function pick(field: ListFilterMenuField, option: ListFilterOption): void {
  if (field.kind === 'multiOptions') {
    field.onChange(toggleListValue(field.values, option.value));
  } else {
    const clears = option.value === ALL_ROW || field.value === option.value;
    field.onChange(clears ? null : option.value);
  }
}

function FieldGroup({ field }: { field: ListFilterMenuField }) {
  const loading = isLoading(field);
  const options =
    field.kind === 'options' && field.allOption
      ? [{ value: ALL_ROW, ...field.allOption }, ...field.options]
      : field.options;
  return (
    // A group that only carries a message has no rows to match a search, so keep it on screen.
    <CommandGroup heading={field.label} forceMount={loading || field.options.length === 0}>
      {loading && <p className="px-2 py-2 text-sm text-muted-foreground">Loading…</p>}
      {!loading && field.options.length === 0 && (
        <p className="px-2 py-2 text-sm text-muted-foreground">Nothing to choose yet.</p>
      )}
      {!loading &&
        options.map(option => {
          const picked = isPicked(field, option);
          return (
            <CommandItem
              key={option.value}
              value={`${field.key}${ROW_SEPARATOR}${option.value}`}
              keywords={[option.label, field.label]}
              onSelect={() => pick(field, option)}
              className="min-h-11 gap-3 px-3"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center border',
                  field.kind === 'multiOptions' ? 'rounded-sm' : 'rounded-full',
                  picked
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-muted-foreground/60'
                )}
              >
                {picked && <Check className="h-3.5 w-3.5" />}
              </span>
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {picked && <span className="sr-only">Selected</span>}
              {option.count !== undefined && (
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {option.count.toLocaleString()}
                </span>
              )}
            </CommandItem>
          );
        })}
    </CommandGroup>
  );
}

export function ListFilterMenu({
  fields,
  className,
  triggerRef,
  sheetOnPhone = false,
  showShortcutKey = true,
}: ListFilterMenuProps) {
  const [open, setOpen] = useState(false);
  // `F` goes through the app's one shortcut hook, so it is ignored while typing in a field or while
  // a dialog is open, like the other single-key shortcuts. It only opens; Escape closes.
  const shortcuts = useMemo<ShortcutDefinition[]>(
    () => [
      {
        id: 'open-list-filter',
        label: 'Open filters',
        keys: 'f',
        category: 'actions',
        action: () => setOpen(true),
      },
    ],
    []
  );
  useKeyboardShortcuts(shortcuts);
  const applied = fields.reduce((total, field) => total + appliedPickCount(field), 0);
  // "No matches." only makes sense when there are values to match; a menu that is all
  // "Loading…" or "Nothing to choose yet." says that instead.
  const hasValues = fields.some(field => !isLoading(field) && field.options.length > 0);
  const isPhone = useMediaQuery(PHONE_QUERY);
  const hasTickBoxes = fields.some(field => field.kind === 'multiOptions');

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      aria-label={applied > 0 ? `Filter, ${applied} applied` : 'Filter'}
      aria-keyshortcuts="F"
      className={cn(
        'inline-flex h-11 items-center gap-2 rounded-lg border border-input px-3 text-sm font-medium',
        'bg-[var(--dialog-input-bg)] shadow-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
    >
      <ListFilter className="h-4 w-4" aria-hidden="true" />
      Filter
      {applied > 0 && (
        <span
          aria-hidden="true"
          className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground"
        >
          {applied}
        </span>
      )}
    </button>
  );
  // Beside the button, not inside it: visible text inside a labelled control must be part of its
  // name (axe label-content-name-mismatch); `aria-keyshortcuts` tells assistive tech instead.
  const shortcutHint = showShortcutKey && (
    <kbd
      aria-hidden="true"
      className="hidden rounded border border-border px-1 text-xs text-muted-foreground lg:inline"
    >
      F
    </kbd>
  );
  const menu = (
    <Command>
      <CommandInput placeholder="Filter by…" />
      {/* MYK9-1727: an empty field means "all", which a tick box alone does not say. */}
      {hasTickBoxes && (
        <p className="border-b px-3 py-2 text-xs text-muted-foreground">
          Tick to show only those. Nothing ticked shows everything.
        </p>
      )}
      <CommandList className="max-h-[min(24rem,60vh)]">
        {hasValues && <CommandEmpty>No matches.</CommandEmpty>}
        {fields.map(field => (
          <FieldGroup key={field.key} field={field} />
        ))}
      </CommandList>
    </Command>
  );

  if (sheetOnPhone && isPhone) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>{trigger}</SheetTrigger>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] overflow-y-auto rounded-t-xl px-2 pb-6 pt-4"
          >
            <SheetHeader className="px-2">
              <SheetTitle>Filters</SheetTitle>
            </SheetHeader>
            {menu}
          </SheetContent>
        </Sheet>
        {shortcutHint}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
          {menu}
        </PopoverContent>
      </Popover>
      {shortcutHint}
    </span>
  );
}
