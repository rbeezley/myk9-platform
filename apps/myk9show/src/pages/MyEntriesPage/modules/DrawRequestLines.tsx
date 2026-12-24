/**
 * A show's random-draw entries, inside its row on My Shows (MYK9-3433 step 5; MYK9-3045). A
 * request is not an entry: nothing is charged and no place is held until the secretary runs the
 * draw. Each line says what happens next and lets the exhibitor withdraw before the draw.
 *
 * Replaces the separate "Your draw entries" list: a draw entry now sits with the show it is for.
 *
 * @module MyEntriesPage/modules/DrawRequestLines
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { drawRequestsKey, lineCopy, type DrawRequestLine } from './drawRequestsRead';

interface DrawRequestLinesProps {
  lines: readonly DrawRequestLine[];
  exhibitorId: string | undefined;
}

export function DrawRequestLines({ lines, exhibitorId }: DrawRequestLinesProps) {
  const queryClient = useQueryClient();
  const withdraw = useMutation({
    mutationFn: async (requestId: string) => {
      const { error } = await supabase.rpc('withdraw_entry_draw_request', {
        p_request_id: requestId,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: drawRequestsKey(exhibitorId) }),
  });

  if (lines.length === 0) return null;

  return (
    <div className="space-y-2" data-testid="draw-request-lines">
      <ul className="space-y-2" aria-label="Draw entries">
        {lines.map(line => (
          <li
            key={line.id}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-muted/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              {/* An unreadable class says less, never "A class". */}
              <p className="break-words text-base">
                <strong className="font-semibold">{line.dogName}</strong>
                {line.className ? `: ${line.className}` : ''}
                {line.trialName ? `, ${line.trialName}` : ''}
              </p>
              <p className="break-words text-sm text-muted-foreground">{lineCopy(line)}</p>
            </div>
            {line.status === 'requested' && (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={withdraw.isPending}
                aria-label={`Withdraw ${line.dogName} from the draw${line.className ? ` for ${line.className}` : ''}${line.trialName ? `, ${line.trialName}` : ''}`}
                onClick={() => withdraw.mutate(line.id)}
              >
                Withdraw
              </Button>
            )}
          </li>
        ))}
      </ul>
      {withdraw.isError && (
        <p className="text-sm text-destructive" role="alert">
          Couldn't withdraw that entry. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
