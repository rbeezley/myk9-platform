/**
 * MYK9-3091 (Codex PR 5303 r1): between a random-draw show's draw period end and its draw, the show takes
 * neither draw requests nor entries online. The exhibitor's wizard says so before class selection instead
 * of refusing at submit. The answer is the server's (`show_draw_period_ended`, the same rule that refuses
 * the request); an online read like the entry method's. Staff modes are untouched: the desk still keys
 * mailed draw entries until the draw runs.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { EntryCloseAvailability } from '@/pages/RegistrationWizardPage/entryCloseGuard';

export const DRAW_PERIOD_ENDED_REASON =
  'The draw period for this show has ended, and the secretary has not run the draw yet. Once it runs, any places left are taken in the order received until entries close, so check back then.';

export const drawPeriodEndedKey = (showId: string) => ['draw-period-ended', showId] as const;

export function useDrawPeriodGate(
  showId: string | undefined,
  availability: EntryCloseAvailability,
  applies: boolean
): EntryCloseAvailability {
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
      return data === true;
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
