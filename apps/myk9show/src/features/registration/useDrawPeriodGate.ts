/**
 * MYK9-3091 (Codex PR 5303 r1): between a random-draw show's draw period end and its draw, the show takes
 * neither draw requests nor entries online. The exhibitor's wizard says so before class selection instead
 * of refusing at submit. The answer is the server's (`show_draw_period_ended`, the same rule that refuses
 * the request); an online read like the entry method's. Staff modes are untouched: the desk still keys
 * mailed draw entries until the draw runs.
 */
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { EntryCloseAvailability } from '@/pages/RegistrationWizardPage/entryCloseGuard';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { showEntryMethodKey } from './useShowEntryMethod';

export const DRAW_PERIOD_ENDED_REASON =
  'The draw period for this show has ended, and the secretary has not run the draw yet. Once it runs, any places left are taken in the order received until entries close, so check back then.';

export const drawPeriodEndedKey = (showId: string) => ['draw-period-ended', showId] as const;

export function useDrawPeriodGate(
  showId: string | undefined,
  availability: EntryCloseAvailability,
  applies: boolean
): EntryCloseAvailability {
  const queryClient = useQueryClient();
  const { data: ended } = useQuery({
    queryKey: drawPeriodEndedKey(showId ?? ''),
    enabled: applies && !!showId && availability.canEnter,
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('show_draw_period_ended', {
        p_show_id: showId as string,
      });
      if (error) throw error;
      const nowEnded = data === true;
      // Open again while this device still thinks the show is in its draw phase: the draw may have run
      // (even unseen, with the tab in the background). Ask for the phase before the wizard reopens, or it
      // would still offer "Enter the draw" (Codex PR 5303 r2, r3). Before the deadline it stays random_draw.
      if (
        showId &&
        !nowEnded &&
        queryClient.getQueryData(showEntryMethodKey(showId)) === 'random_draw'
      ) {
        await queryClient.refetchQueries({ queryKey: showEntryMethodKey(showId) });
        // If the draw has run, it filled places: refresh class availability before the wizard reopens.
        if (queryClient.getQueryData(showEntryMethodKey(showId)) !== 'random_draw') {
          await queryClient.invalidateQueries({ queryKey: classAvailabilityQueryKey(showId) });
        }
      }
      return nowEnded;
    },
  });
  return useMemo(
    () =>
      applies && availability.canEnter && ended === true
        ? {
            ...availability,
            canEnter: false,
            unavailableReason: 'draw_pending',
            reason: DRAW_PERIOD_ENDED_REASON,
          }
        : availability,
    [applies, availability, ended]
  );
}
