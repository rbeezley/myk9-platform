/**
 * The phone form of `ListViewToggle`: one 44 px button that names the current view and opens a
 * "View as" menu of the rest (MYK9-2989). Four labelled segments do not fit beside the Near field
 * on a phone, and a menu keeps every view reachable.
 */

import { ChevronDown, LayoutGrid, List, Table2, CalendarDays, Network, Map } from 'lucide-react';
import type { ViewMode as ViewToggleMode } from '@/components/common/ViewToggle';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

const iconMap = {
  grid: LayoutGrid,
  list: List,
  table: Table2,
  calendar: CalendarDays,
  flow: Network,
  map: Map,
} as const;

interface ListViewMenuProps {
  modes: readonly ViewToggleMode[];
  active: string;
  onChange: (mode: string) => void;
  className?: string;
}

export function ListViewMenu({ modes, active, onChange, className }: ListViewMenuProps) {
  if (modes.length <= 1) return null;
  const current = modes.find(mode => mode.key === active) ?? modes[0];
  if (!current) return null;
  const CurrentIcon = iconMap[current.icon];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild nativeButton>
        <button
          type="button"
          data-testid="view-menu"
          className={cn(
            'inline-flex h-11 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium shadow-card transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className
          )}
        >
          <CurrentIcon className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">View as: </span>
          {current.label}
          <ChevronDown className="h-4 w-4 opacity-60" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>View as</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={current.key} onValueChange={value => onChange(value)}>
            {modes.map(mode => {
              const Icon = iconMap[mode.icon];
              return (
                <DropdownMenuRadioItem key={mode.key} value={mode.key} className="min-h-11 gap-2">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {mode.label}
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
