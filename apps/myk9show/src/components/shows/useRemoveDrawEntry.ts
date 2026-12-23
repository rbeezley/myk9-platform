/**
 * MYK9-3412: removing a mailed entry from the draw. The panel owns it, so a refusal is still shown
 * when the list itself has gone (the draw ran on another device).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { drawEntriesKey, type DrawEntry } from './drawEntries';
import { drawStateKey } from './drawState';

export function removeDrawErrorMessage(error: unknown, entry: DrawEntry): string {
  const who = `${entry.dogName} (${entry.className}) was not removed.`;
  // The server answers "not found" to anyone who may not remove it, such as a club admin.
  const { code } = error as { code?: string };
  if (code === 'P0002') {
    return `${who} Only this show\u2019s secretary can remove a draw entry.`;
  }
  if (code === '55000') return `${who} The draw may already have run.`;
  return `${who} Check your connection, refresh the list and try again.`;
}

export function useRemoveDrawEntry(showId: string) {
  const queryClient = useQueryClient();
  return useMutation({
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
}
