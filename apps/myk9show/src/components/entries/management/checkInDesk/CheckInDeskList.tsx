import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DeskTally } from './checkInDeskDay';
import type { PeopleRosterPerson } from './peopleRoster';

export interface CheckInDeskListRow {
  person: PeopleRosterPerson;
  tally: DeskTally;
  /** "Owes $40.00", or "Balance due" when one line cannot say it. */
  owed: string | null;
  /** A pull the exhibitor flagged is still waiting for the desk's answer. */
  pullFlagged: boolean;
}

/** Where one exhibitor stands: grey not checked in, amber partly, green all (MYK9-3588). */
function StatusChip({ tally }: { tally: DeskTally }) {
  const base =
    'ml-auto flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums';
  if (tally.total === 0) {
    return <span className={cn(base, 'bg-muted text-muted-foreground')}>No runs</span>;
  }
  if (tally.in === tally.total) {
    return (
      <span className={cn(base, 'bg-success/15 text-success')}>
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        Checked in
      </span>
    );
  }
  if (tally.in > 0 || tally.partial > 0) {
    return (
      <span className={cn(base, 'border border-warning bg-warning/15 text-warning')}>
        {tally.in === 0 ? 'Partly checked in' : `${tally.in} of ${tally.total}`}
      </span>
    );
  }
  return (
    <span className={cn(base, 'bg-muted text-muted-foreground')}>{`0 of ${tally.total}`}</span>
  );
}

/** "#114 #115 · Poppy, Pip"; a long string of dogs is counted instead of cut off. */
function dogsLine(person: PeopleRosterPerson): string {
  if (person.dogNames.length > 3) return `${person.dogNames.length} dogs`;
  const armbands = person.armbands.map(armband => `#${armband}`).join(' ');
  return [armbands, person.dogNames.join(', ')].filter(Boolean).join(' · ');
}

/** The exhibitor column of the desk: one row each, the chosen one marked and kept in sight. */
export function CheckInDeskList({
  rows,
  selectedId,
  onSelect,
}: {
  rows: readonly CheckInDeskListRow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const selectedRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  return (
    <ul aria-label="Exhibitors" className="space-y-1.5 p-0.5">
      {rows.map(({ person, tally, owed, pullFlagged }) => {
        const selected = person.id === selectedId;
        return (
          <li key={person.id}>
            <button
              ref={selected ? selectedRef : undefined}
              type="button"
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelect(person.id)}
              className={cn(
                'flex min-h-14 w-full scroll-my-2 flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected && 'border-primary bg-primary/10 outline outline-2 outline-primary'
              )}
            >
              {/* A real basis, so at large text the chip wraps below instead of crushing the name. */}
              <span className="min-w-0 flex-1 basis-32">
                <span
                  className={cn(
                    'block truncate text-sm font-semibold',
                    selected && 'font-bold text-primary'
                  )}
                >
                  {person.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {dogsLine(person)}
                </span>
                {owed && <span className="block text-xs font-medium text-warning">{owed}</span>}
                {pullFlagged && (
                  <span className="block text-xs font-medium text-warning">Pull to confirm</span>
                )}
              </span>
              <StatusChip tally={tally} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
