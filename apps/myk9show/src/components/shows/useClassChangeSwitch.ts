/**
 * The Class changes card's two on/off settings (MYK9-1929, MYK9-2425): Save
 * Changes writes each one that moved, and only its own column (MYK9-3697).
 *
 *   afterClose   shows.allow_class_changes_after_close
 *   sameDay      shows.allow_same_day_move_ups
 *
 * Both columns default to allowed.
 */
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { TablesUpdate } from '@/types/supabase';

export interface ClassChangeSettings {
  afterClose: boolean;
  sameDay: boolean;
}

export type ClassChangeSwitchName = keyof ClassChangeSettings;

export const classChangeSettingsKey = (showId: string) =>
  ['class-change-settings', showId] as const;

export const classChangeSettingsQueryOptions = (showId: string) =>
  queryOptions({
    queryKey: classChangeSettingsKey(showId),
    queryFn: async (): Promise<ClassChangeSettings> => {
      const { data, error } = await supabase
        .from('shows')
        .select('allow_class_changes_after_close, allow_same_day_move_ups')
        .eq('id', showId)
        .single();
      if (error) throw error;
      return {
        afterClose: data.allow_class_changes_after_close,
        sameDay: data.allow_same_day_move_ups,
      };
    },
    enabled: !!showId,
  });

function payloadFor(name: ClassChangeSwitchName, enabled: boolean): TablesUpdate<'shows'> {
  return name === 'afterClose'
    ? { allow_class_changes_after_close: enabled }
    : { allow_same_day_move_ups: enabled };
}

export function useClassChangeSwitch(showId: string, name: ClassChangeSwitchName) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: async (enabled: boolean) => {
      // An UPDATE the shows policy filters out returns no error and no row, so ask for the
      // row back: `.single()` fails unless exactly this show was saved.
      const { error } = await supabase
        .from('shows')
        .update(payloadFor(name, enabled))
        .eq('id', showId)
        .select('id')
        .single();
      if (error) throw error;
    },
    // Write the saved value into the cache before the card drops its staged one, so the switch
    // never flickers back to the old position while a refetch runs.
    onSuccess: (_result, enabled) => {
      queryClient.setQueryData<ClassChangeSettings>(classChangeSettingsKey(showId), current =>
        current ? { ...current, [name]: enabled } : current
      );
    },
  });

  return {
    isPending: mutation.isPending,
    isError: mutation.isError,
    save: mutation.mutateAsync,
    reset: mutation.reset,
  };
}
