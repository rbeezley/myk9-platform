/**
 * MYK9-3282: the one server call that previews and applies moving every trial together
 * (`move_show_trial_days`), and the re-read of this device's copy after an apply.
 */
import { supabase } from '@/lib/supabase';
import { replicatedShowsTable, replicatedTrialsTable } from '@/services/replication';
import { hasPendingLocalWritesOrUnknown } from '@/services/database/_shared/pendingWrites';
import { useShowStore } from '@/store/showStore';
import { useTrialStore } from '@/store/trialStore';
import { reportDebug } from '@/utils/standardizedErrorHandler';

export interface MoveTrialsBlocker {
  code: string;
  trial?: string;
  close?: string;
}

export interface MoveTrialsWarning {
  code: 'entries_close_until' | 'entries_end_now' | 'entries_reopen';
  day: string;
}

export interface MoveTrialsResult {
  applied: boolean;
  fingerprint: string;
  delta_days: number;
  trials: Array<{ id: string; name: string | null; trial_number: string | null; date: string }>;
  entry_open: string | null;
  entry_open_time: string | null;
  new_entry_open: string | null;
  entry_close: string | null;
  entry_close_time: string | null;
  new_entry_close: string | null;
  draw_ran: boolean;
  /** Random-draw shows: the day requests stop. Moves with the entry window. */
  draw_close: string | null;
  draw_close_time: string | null;
  new_draw_close: string | null;
  draw_held_on: string | null;
  early_discount_ends: string | null;
  waitlist_close: string | null;
  withdrawal_cutoff: string | null;
  mail_in_release: string | null;
  premium_published: boolean;
  email_count: number;
  blockers: MoveTrialsBlocker[];
  warnings: MoveTrialsWarning[];
}

export interface MoveTrialsRequest {
  showId: string;
  newFirstDay: string;
  shiftEntryWindow: boolean;
}

/** Applying needs the preview's fingerprint; without one the server only previews. */
export async function callMoveShowTrialDays(
  request: MoveTrialsRequest,
  fingerprint?: string
): Promise<MoveTrialsResult> {
  // The generated types gain this function at the first regeneration after the migration push.
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: 'move_show_trial_days',
    args: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
  const { data, error } = await rpc('move_show_trial_days', {
    p_show_id: request.showId,
    p_new_first_day: request.newFirstDay,
    p_shift_entry_window: request.shiftEntryWindow,
    p_apply: fingerprint !== undefined,
    p_fingerprint: fingerprint ?? null,
  });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as MoveTrialsResult;
}

/**
 * A change still waiting on this device would be sent after the move and put old days back,
 * so the move waits for it.
 */
export const hasUnsentChanges = (): Promise<boolean> => hasPendingLocalWritesOrUnknown();

/** Brings this device's trials and show in line with what the server now holds. */
export async function refreshAfterMove(showId: string): Promise<void> {
  const forced = { forceFullSync: true };
  try {
    await Promise.all([
      replicatedTrialsTable.sync(showId, forced),
      replicatedShowsTable.sync('', forced),
    ]);
    await Promise.all([useShowStore.getState().loadShows(), useTrialStore.getState().loadTrials()]);
  } catch (error) {
    // The move is already saved; the next sync brings it in.
    reportDebug('store', 'Could not re-read the show after moving its trials', {
      showId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
