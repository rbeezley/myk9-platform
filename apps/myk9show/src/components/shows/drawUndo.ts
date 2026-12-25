/**
 * MYK9-3412: the one undo a paper-only draw allows. Whether it is allowed, and why not, is the server's
 * answer (`entry_draw_undo_status`, the same rule `undo_entry_draw` enforces); this only reads and asks.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedWaitlistEntriesTable } from '@/services/replication/ReplicatedWaitlistEntriesTable';
import { invalidateAfterDraw } from './invalidateAfterDraw';
import { drawUndoKey } from './drawState';

export interface DrawUndoStatus {
  /** Why the draw on record cannot be undone, in the server's words; null when it can. */
  blocker: string | null;
  until: string | null;
  undone: { runAt: string; undoneAt: string; reason: string } | null;
}

interface StatusPayload {
  blocker: string | null;
  until: string | null;
  undone: { run_at: string; undone_at: string; reason: string } | null;
}

async function readDrawUndoStatus(showId: string): Promise<DrawUndoStatus | null> {
  const { data, error } = await supabase.rpc('entry_draw_undo_status', { p_show_id: showId });
  if (error) throw error;
  if (!data) return null;
  const { blocker, until, undone } = data as unknown as StatusPayload;
  return {
    blocker,
    until,
    undone: undone && {
      runAt: undone.run_at,
      undoneAt: undone.undone_at,
      reason: undone.reason,
    },
  };
}

export function useDrawUndoStatus(showId: string) {
  return useQuery({
    queryKey: drawUndoKey(showId),
    queryFn: () => readDrawUndoStatus(showId),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/**
 * MYK9-3558: an undo removes places (entries the secretary's view then hides, waitlist rows deleted
 * outright), and an incremental pass never sees a removal. Only a full read drops them from this
 * device. Never throws: the undo is already decided, and a later full sync catches up.
 */
async function rereadAfterUndo(showId: string): Promise<void> {
  const full = { forceFullSync: true };
  await Promise.allSettled([
    replicatedEntriesTable.sync(showId, full),
    replicatedWaitlistEntriesTable.sync('', full),
  ]);
}

export function useUndoDraw(showId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // Removing offers must not wait in a queue and fire after the secretary has gone.
    networkMode: 'always',
    mutationFn: async (reason: string) => {
      const { error } = await supabase.rpc('undo_entry_draw', {
        p_show_id: showId,
        p_reason: reason,
      });
      if (error) throw error;
    },
    // A success waits for the re-read, so she cannot run the draw again while this device still lists
    // the removed places. A failure is reported at once: on a dropped connection the reads retry for
    // a long time, and they still run behind it in case the server had committed.
    onSettled: (_data, error) => {
      const caughtUp = rereadAfterUndo(showId).then(() => invalidateAfterDraw(queryClient, showId));
      return error ? undefined : caughtUp;
    },
  });
}

export function undoDrawErrorMessage(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if ((code === '55000' || code === '22023') && message) return message;
  if (code === '42501') return 'Only this show’s secretary can undo the draw.';
  return 'The draw was not undone. Nothing was changed. Check your connection and try again.';
}
