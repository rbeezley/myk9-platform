/**
 * MYK9-3412: the entries waiting for the draw, by class, so the secretary can check them against the
 * paper forms. A mailed entry she keyed wrong can be removed; an online one is the exhibitor's own.
 */

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { useClassAvailability, type ClassAvailability } from '@/hooks/useClassAvailability';
import type { DrawEntry } from './drawEntries';

/**
 * Open places under the class's own and its judge's day limits; null when it has neither. The show's
 * total is shared by every class, so it is said once for the list instead.
 */
function openPlaces(c: ClassAvailability | undefined): number | null {
  if (!c) return null;
  if (c.classOrJudgeDayFull) return 0;
  const limits = [
    ...(c.entryLimit > 0 ? [Math.max(0, c.entryLimit - c.currentEntries)] : []),
    ...(c.judgeId ? [c.judgeDayAvailable] : []),
  ];
  return limits.length > 0 ? Math.min(...limits) : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const groupLabel = (e: DrawEntry) =>
  e.trialName ? `${e.className} (${e.trialName})` : e.className;

export function DrawEntriesList({
  showId,
  entries,
  disabled,
  onRemove,
}: {
  showId: string;
  entries: DrawEntry[];
  disabled: boolean;
  onRemove: (entry: DrawEntry) => void;
}) {
  const [removing, setRemoving] = useState<DrawEntry | null>(null);
  // The places are a help, not part of the check: the list still shows if they cannot be read.
  const { classes } = useClassAvailability(showId);
  const availability = new Map(classes.map(c => [c.classId, c]));

  const groups = new Map<string, DrawEntry[]>();
  for (const entry of entries) {
    const rows = groups.get(entry.classId);
    if (rows) rows.push(entry);
    else groups.set(entry.classId, [entry]);
  }
  const judgesShared = [...groups.keys()].some(id => availability.get(id)?.judgeId);
  const limitedTrials = new Map(
    classes.filter(c => typeof c.trialRemaining === 'number').map(c => [c.trialId, c])
  );
  const showRemaining = classes.find(c => (c.showRemaining ?? null) !== null)?.showRemaining;

  return (
    <div className="space-y-4" data-testid="draw-entries">
      {showRemaining !== undefined && showRemaining !== null && (
        <p className="text-sm">
          The show has room for {plural(showRemaining, 'more entry', 'more entries')} in all, shared
          by every class.
        </p>
      )}
      {[...limitedTrials.values()].map(({ trialId, trialName, trialRemaining }) => (
        <p key={trialId} className="text-sm">
          {trialName} has room for {plural(trialRemaining ?? 0, 'more entry', 'more entries')},
          shared by its classes.
        </p>
      ))}
      {[...groups].map(([classId, rows]) => {
        const first = rows[0]!;
        const info = availability.get(classId);
        const places = openPlaces(info);
        const label = groupLabel(first);
        return (
          <section key={classId} aria-label={label}>
            <h4 className="text-sm font-semibold">{label}</h4>
            <p className="text-sm text-muted-foreground">
              {plural(rows.length, 'entry', 'entries')}
              {places === null ? '' : `, ${plural(places, 'place', 'places')} open`}
            </p>
            <ul className="divide-y divide-border">
              {rows.map(entry => (
                <li key={entry.id} className="flex min-h-11 flex-wrap items-center gap-x-4 py-1">
                  <span className="font-medium">{entry.dogName}</span>
                  <span className="text-sm">{entry.ownerName}</span>
                  <span className="text-sm text-muted-foreground">
                    {entry.mailed ? 'Mailed' : 'Online'}
                  </span>
                  {entry.mailed && (
                    <Button
                      variant="outline"
                      className="ml-auto min-h-11"
                      aria-label={`Remove ${entry.dogName} from ${label}`}
                      disabled={disabled}
                      onClick={() => setRemoving(entry)}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className="text-sm text-muted-foreground">
        The draw skips any entry that can no longer be entered, such as one in a cancelled class,
        and counts it as not eligible.
      </p>
      {judgesShared && (
        <p className="text-sm text-muted-foreground">
          Classes under one judge share that day&rsquo;s places.
        </p>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={open => {
          if (!open) setRemoving(null);
        }}
        title="Remove from the draw?"
        description={
          removing
            ? `${removing.dogName}${removing.ownerName ? ` (${removing.ownerName})` : ''} will not be drawn for ${groupLabel(removing)}. To put it back, key the entry again.`
            : ''
        }
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (removing) onRemove(removing);
        }}
      />
    </div>
  );
}
