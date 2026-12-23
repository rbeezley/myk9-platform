/**
 * MYK9-3412: the entries waiting for the draw, by class, so the secretary can check them against the
 * paper forms. A mailed entry she keyed wrong can be removed; an online one is the exhibitor's own.
 */

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { useClassAvailability, type ClassAvailability } from '@/hooks/useClassAvailability';
import { supabase } from '@/lib/supabase';
import { drawEntriesKey, type DrawEntry } from './drawEntries';
import { drawStateKey } from './drawState';

/** Open places under every limit that applies; null when the class has none. */
function openPlaces(c: ClassAvailability | undefined): number | null {
  if (!c) return null;
  const limited = c.entryLimit > 0 || c.judgeId !== null || (c.showRemaining ?? null) !== null;
  return limited || c.isFull ? c.spotsAvailable : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function DrawEntriesList({
  showId,
  entries,
  offline,
}: {
  showId: string;
  entries: DrawEntry[];
  offline: boolean;
}) {
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<DrawEntry | null>(null);
  // The places are a help, not part of the check: the list still shows if they cannot be read.
  const { classes } = useClassAvailability(showId);
  const availability = new Map(classes.map(c => [c.classId, c]));

  const remove = useMutation({
    // Never queued: a removal must not fire after the draw, or after she has gone.
    networkMode: 'always',
    mutationFn: async (entry: DrawEntry) => {
      const { error } = await supabase.rpc('withdraw_entry_draw_request', {
        p_request_id: entry.id,
      });
      if (error) throw error;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: drawEntriesKey(showId) });
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
    },
  });

  const groups = new Map<string, DrawEntry[]>();
  for (const entry of entries) {
    const rows = groups.get(entry.classId);
    if (rows) rows.push(entry);
    else groups.set(entry.classId, [entry]);
  }
  const judgesShared = [...groups.keys()].some(id => availability.get(id)?.judgeId);

  return (
    <div className="space-y-4" data-testid="draw-entries">
      {[...groups].map(([classId, rows]) => {
        const first = rows[0]!;
        const places = openPlaces(availability.get(classId));
        const label = first.trialName ? `${first.className} (${first.trialName})` : first.className;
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
                      disabled={offline || remove.isPending}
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
      {judgesShared && (
        <p className="text-sm text-muted-foreground">
          Classes under one judge share that day&rsquo;s places.
        </p>
      )}
      {remove.isError && (
        <p className="text-sm text-destructive" role="alert">
          That entry was not removed. Refresh the list and try again.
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
            ? `${removing.dogName} will not be drawn for ${removing.className}. To put it back, key the entry again.`
            : ''
        }
        confirmLabel="Remove"
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
      />
    </div>
  );
}
