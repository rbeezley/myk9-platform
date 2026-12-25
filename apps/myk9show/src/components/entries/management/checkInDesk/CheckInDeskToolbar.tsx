import { useRef, useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { CheckInDeskFilter } from './checkInDeskModel';
import { deskDayTitle, type DeskDays } from './checkInDeskDay';

/** The chosen show day, with the others one tap away (MYK9-3588). */
export function CheckInDeskDayPicker({
  days,
  day,
  onSelect,
}: {
  days: DeskDays;
  day: string;
  onSelect: (day: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const label = deskDayTitle(day, days.today);
  if (days.all.length < 2) {
    return (
      <p className="flex min-h-11 items-center gap-1.5 text-sm font-medium">
        <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {label}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        ref={toggleRef}
        type="button"
        variant="outline"
        className="min-h-11 gap-1.5"
        data-desk-day
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <CalendarDays className="h-4 w-4" aria-hidden="true" />
        {label}
        <ChevronDown className={cn('h-4 w-4', open && 'rotate-180')} aria-hidden="true" />
      </Button>
      {open && (
        <ul aria-label="Show days" className="flex flex-wrap gap-1">
          {days.all.map(option => (
            <li key={option}>
              <Button
                type="button"
                variant={option === day ? 'default' : 'outline'}
                className="min-h-11"
                aria-current={option === day ? 'date' : undefined}
                onClick={() => {
                  onSelect(option);
                  setOpen(false);
                  toggleRef.current?.focus();
                }}
              >
                {deskDayTitle(option, days.today)}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const FILTERS: ReadonlyArray<{ id: CheckInDeskFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'not-checked-in', label: 'Not checked in' },
  { id: 'checked-in', label: 'Checked in' },
];

/** All / Not checked in / Checked in, as one row of choices rather than a dropdown. */
export function CheckInDeskFilterSwitch({
  filter,
  counts,
  onSelect,
}: {
  filter: CheckInDeskFilter;
  counts: Record<CheckInDeskFilter, number>;
  onSelect: (filter: CheckInDeskFilter) => void;
}) {
  return (
    <fieldset className="flex max-w-full gap-1 rounded-lg border bg-muted p-1 max-sm:w-full max-sm:flex-wrap">
      <legend className="sr-only">Check-in desk views</legend>
      {FILTERS.map(option => (
        <label
          key={option.id}
          className={cn(
            'flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm font-medium max-sm:flex-auto max-sm:gap-1 max-sm:px-1 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
            filter === option.id
              ? 'bg-card text-foreground shadow-card ring-1 ring-input'
              : 'text-muted-foreground'
          )}
        >
          <input
            type="radio"
            name="check-in-desk-view"
            className="sr-only"
            checked={filter === option.id}
            onChange={() => onSelect(option.id)}
          />
          {option.label}
          <span className="tabular-nums text-muted-foreground">{counts[option.id]}</span>
        </label>
      ))}
    </fieldset>
  );
}
