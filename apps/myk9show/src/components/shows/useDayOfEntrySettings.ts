/**
 * The Day-of entries card's setting (MYK9-3065): shows.accepts_day_of_entries, saved on its own
 * and only its own column, in the style of useClassChangeSwitch. It reads the show's close and
 * first-trial facts too, so the card can say why the switch cannot go on before asking the
 * server (the trigger on shows is the backstop, `private.day_of_entry_close_problem`).
 */
import { useEffect, useState } from 'react';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { showQueryKeys } from '@/hooks/queries/useShowsDatabase';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { supabase } from '@/lib/supabase';
import {
  dayOfEntryCloseProblem,
  dayOfEntryProblemFromHint,
  type DayOfEntryProblem,
  type DayOfEntryTrial,
} from '@/features/dayOfEntry/dayOfEntryRule';

export interface DayOfEntrySettings {
  accepts: boolean;
  /** MYK9-3085: the last day of the early-entry discount the premium states; null = none. */
  earlyDiscountEndsOn: string | null;
  /**
   * MYK9-3098: whether the date can change a price: the day-of fee is above the pre-entry fee.
   * The same test `private.show_early_discount_over` makes; false when either fee is unset.
   */
  discountHasHigherPrice: boolean;
  /** The problem with turning it on right now, undefined when fine or unknown. */
  problem: DayOfEntryProblem | undefined;
  entryCloseDate: string | null;
  entryCloseTime: string | null;
  /** The show's live trials, so the Edit show form can check a moved close before it saves. */
  trials: DayOfEntryTrial[];
}

export const dayOfEntrySettingsKey = (showId: string) => ['day-of-entry-settings', showId] as const;

export const dayOfEntrySettingsQueryOptions = (showId: string) =>
  queryOptions({
    queryKey: dayOfEntrySettingsKey(showId),
    queryFn: async (): Promise<DayOfEntrySettings> => {
      const { data, error } = await supabase
        .from('shows')
        .select(
          'accepts_day_of_entries, early_discount_ends_on, pre_entry_fee, day_of_show_fee, entry_close_date, entry_close_time, trials(date, planned_start_time, deleted_at)'
        )
        .eq('id', showId)
        .single();
      if (error) throw error;
      const trials = (data.trials ?? [])
        .filter(trial => !trial.deleted_at)
        .map(trial => ({ date: trial.date, plannedStartTime: trial.planned_start_time }));
      return {
        accepts: data.accepts_day_of_entries,
        earlyDiscountEndsOn: data.early_discount_ends_on,
        discountHasHigherPrice:
          data.pre_entry_fee != null &&
          data.day_of_show_fee != null &&
          Number(data.day_of_show_fee) > Number(data.pre_entry_fee),
        problem: dayOfEntryCloseProblem({
          entryCloseDate: data.entry_close_date,
          entryCloseTime: data.entry_close_time,
          trials,
        }),
        entryCloseDate: data.entry_close_date,
        entryCloseTime: data.entry_close_time,
        trials,
      };
    },
    // The close is edited on another tab of the same panel: always re-read it.
    staleTime: 0,
    enabled: !!showId,
  });

export interface DayOfEntrySwitch {
  checked: boolean;
  isPending: boolean;
  isError: boolean;
  /** True for a few seconds after a change saved, so the switch can say so (auto-save has no button). */
  justSaved: boolean;
  /** The refusal the server gave, when it knew why. */
  refusal: DayOfEntryProblem | undefined;
  save: (enabled: boolean) => void;
}

export function useDayOfEntrySwitch(showId: string, stored: boolean | undefined): DayOfEntrySwitch {
  const queryClient = useQueryClient();
  // Optional: the provider wraps the app; a test without it simply skips the pull.
  const syncTable = useOptionalReplicationSyncActions()?.syncTable;
  const [pending, setPending] = useState<boolean | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [justSaved]);
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      // An UPDATE the shows policy filters out returns no error and no row, so ask for the row
      // back: `.single()` fails unless exactly this show was saved.
      const { error } = await supabase
        .from('shows')
        // Off clears the early-discount date in the same write: the table refuses one without it.
        .update(
          enabled
            ? { accepts_day_of_entries: true }
            : { accepts_day_of_entries: false, early_discount_ends_on: null }
        )
        .eq('id', showId)
        .select('id')
        .single();
      if (error) throw error;
    },
    onMutate: enabled => {
      setPending(enabled);
      setJustSaved(false);
    },
    onSuccess: async (_result, enabled) => {
      setJustSaved(true);
      queryClient.setQueryData<DayOfEntrySettings>(dayOfEntrySettingsKey(showId), current =>
        current
          ? {
              ...current,
              accepts: enabled,
              earlyDiscountEndsOn: enabled ? current.earlyDiscountEndsOn : null,
            }
          : current
      );
      // The Show Flyer and the entry notice read the show from the replica: pull it first, so
      // the refetch below cannot write the old value back into the caches.
      try {
        await syncTable?.('shows');
      } catch {
        // Offline or failed: the refetch below still runs; the next sync catches up.
      }
      void queryClient.invalidateQueries({ queryKey: showQueryKeys.detail(showId) });
      void queryClient.invalidateQueries({ queryKey: showQueryKeys.lists() });
    },
    onSettled: () => setPending(null),
  });

  const hint = (mutation.error as { hint?: unknown } | null)?.hint;
  return {
    checked: pending ?? stored ?? false,
    isPending: mutation.isPending,
    isError: mutation.isError,
    justSaved,
    refusal: dayOfEntryProblemFromHint(hint),
    save: mutation.mutate,
  };
}

/**
 * MYK9-3085: saves the early-discount end date alone (null clears it). Since MYK9-3098 it sets
 * the price: from the next day new entries pay the day-of fee.
 */
export function useEarlyDiscountEnd(showId: string) {
  const queryClient = useQueryClient();
  const syncTable = useOptionalReplicationSyncActions()?.syncTable;
  return useMutation({
    mutationFn: async (endsOn: string | null) => {
      const { error } = await supabase
        .from('shows')
        .update({ early_discount_ends_on: endsOn })
        .eq('id', showId)
        .select('id')
        .single();
      if (error) throw error;
    },
    onSuccess: async (_result, endsOn) => {
      queryClient.setQueryData<DayOfEntrySettings>(dayOfEntrySettingsKey(showId), current =>
        current ? { ...current, earlyDiscountEndsOn: endsOn } : current
      );
      // MYK9-3098: registration prices from the replicated show, so pull it now, or a desk
      // that goes offline before the next sync would price with the old date.
      try {
        await syncTable?.('shows');
      } catch {
        // Offline or failed: the refetch below still runs; the next sync catches up.
      }
      void queryClient.invalidateQueries({ queryKey: showQueryKeys.detail(showId) });
      void queryClient.invalidateQueries({ queryKey: showQueryKeys.lists() });
    },
  });
}
