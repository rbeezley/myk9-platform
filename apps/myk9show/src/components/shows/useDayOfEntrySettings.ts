/**
 * The Day-of entries card's setting (MYK9-3065): shows.accepts_day_of_entries, saved on its own
 * and only its own column, in the style of useClassChangeSwitch. It reads the show's close and
 * first-trial facts too, so the card can say why the switch cannot go on before asking the
 * server (the trigger on shows is the backstop, `private.day_of_entry_close_problem`).
 */
import { useState } from 'react';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import {
  dayOfEntryCloseProblem,
  dayOfEntryProblemFromHint,
  type DayOfEntryProblem,
} from '@/features/dayOfEntry/dayOfEntryRule';

export interface DayOfEntrySettings {
  accepts: boolean;
  /** The problem with turning it on right now, undefined when fine or unknown. */
  problem: DayOfEntryProblem | undefined;
  entryCloseDate: string | null;
  entryCloseTime: string | null;
}

export const dayOfEntrySettingsKey = (showId: string) => ['day-of-entry-settings', showId] as const;

export const dayOfEntrySettingsQueryOptions = (showId: string) =>
  queryOptions({
    queryKey: dayOfEntrySettingsKey(showId),
    queryFn: async (): Promise<DayOfEntrySettings> => {
      const { data, error } = await supabase
        .from('shows')
        .select(
          'accepts_day_of_entries, entry_close_date, entry_close_time, trials(date, planned_start_time, deleted_at)'
        )
        .eq('id', showId)
        .single();
      if (error) throw error;
      const trials = (data.trials ?? [])
        .filter(trial => !trial.deleted_at)
        .map(trial => ({ date: trial.date, plannedStartTime: trial.planned_start_time }));
      return {
        accepts: data.accepts_day_of_entries,
        problem: dayOfEntryCloseProblem({
          entryCloseDate: data.entry_close_date,
          entryCloseTime: data.entry_close_time,
          trials,
        }),
        entryCloseDate: data.entry_close_date,
        entryCloseTime: data.entry_close_time,
      };
    },
    enabled: !!showId,
  });

export interface DayOfEntrySwitch {
  checked: boolean;
  isPending: boolean;
  isError: boolean;
  /** The refusal the server gave, when it knew why. */
  refusal: DayOfEntryProblem | undefined;
  save: (enabled: boolean) => void;
}

export function useDayOfEntrySwitch(showId: string, stored: boolean | undefined): DayOfEntrySwitch {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<boolean | null>(null);
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      // An UPDATE the shows policy filters out returns no error and no row, so ask for the row
      // back: `.single()` fails unless exactly this show was saved.
      const { error } = await supabase
        .from('shows')
        .update({ accepts_day_of_entries: enabled })
        .eq('id', showId)
        .select('id')
        .single();
      if (error) throw error;
    },
    onMutate: enabled => setPending(enabled),
    onSuccess: (_result, enabled) => {
      queryClient.setQueryData<DayOfEntrySettings>(dayOfEntrySettingsKey(showId), current =>
        current ? { ...current, accepts: enabled } : current
      );
    },
    onSettled: () => setPending(null),
  });

  const hint = (mutation.error as { hint?: unknown } | null)?.hint;
  return {
    checked: pending ?? stored ?? false,
    isPending: mutation.isPending,
    isError: mutation.isError,
    refusal: dayOfEntryProblemFromHint(hint),
    save: mutation.mutate,
  };
}
