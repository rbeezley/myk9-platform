import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { TablesUpdate } from '@/types/supabase';
import { logger } from '@/services/LoggingService';
import { useWizardStore } from '@/store/wizardStore';
import { isDefaultEntryAcceptance } from '@/store/wizardStore.entryAcceptance';
import { drawWindowRefusalMessage } from '@/features/_shared/drawWindowMinimum';
import { showEntryMethodKey } from '@/features/registration/useShowEntryMethod';
import { waitListSettingsKey } from '@/components/shows/useWaitListSwitch';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { showQueryKeys } from '@/hooks/queries/useShowsDatabase';

type Warn = { warning: (message: string) => void };
interface Refresh {
  queryClient: QueryClient;
  syncTable: (tableName: string) => Promise<void>;
}

const WHERE = 'Set them in Edit show, on the Waitlist & draw tab.';

/** One guarded write: exactly one updated row counts, a permission refusal can come back as success with none. */
async function writeShow(showId: string, patch: TablesUpdate<'shows'>): Promise<void> {
  const { data, error } = await supabase.from('shows').update(patch).eq('id', showId).select('id');
  if (error) throw error;
  if (data?.length !== 1) throw new Error('The entry settings were not saved');
}

/**
 * Write the Limits step's entry method and waitlist choices to a NEW show (MYK9-3185). Nothing is
 * written when the secretary left them at the defaults; an edit draft (Add trials / Add classes)
 * never writes them. The waitlist settings and the entry method are written separately, so the
 * database refusing a random draw on a window under 7 days (22023) cannot take the waitlist with
 * it, and its own plain message is shown instead of a generic failure.
 */
export async function saveAndReportEntryAcceptance(
  showId: string,
  notifications: Warn,
  refresh: Refresh
): Promise<void> {
  const state = useWizardStore.getState();
  if (state.editBaselineJudgeIds !== null) return;
  const choice = state.entryAcceptance;
  if (!choice || isDefaultEntryAcceptance(choice)) return;
  // Only what differs from a new show's defaults is written, so each write is a real change.
  const writes: Array<{ patch: TablesUpdate<'shows'>; failure: string }> = [];
  if (choice.allowWaitlists) {
    writes.push({
      patch: { allow_waitlist: true, waitlist_limit: choice.waitlistLimit },
      failure: "The show's waitlist settings could not be saved.",
    });
  }
  if (choice.entryMethod === 'random_draw') {
    // The draw period end rides with the entry method: the database checks the window against both.
    const closeDate = choice.drawCloseDate ?? null;
    writes.push({
      patch: {
        entry_method: 'random_draw',
        ...(closeDate
          ? { draw_close_date: closeDate, draw_close_time: choice.drawCloseTime ?? null }
          : {}),
      },
      failure: "The show's entry method could not be saved.",
    });
    // Information only (the premium states it): its own write, so a refused window cannot take it.
    if (choice.drawHeldOn) {
      writes.push({
        patch: { draw_held_on: choice.drawHeldOn },
        failure: 'The day the draw is held could not be saved.',
      });
    }
  }
  const failures: string[] = [];
  let anySaved = false;
  for (const { patch, failure } of writes) {
    try {
      await writeShow(showId, patch);
      anySaved = true;
    } catch (error) {
      logger.warn('Failed to save the wizard entry settings', 'wizard', {
        error: error instanceof Error ? error.message : String(error),
      });
      failures.push(drawWindowRefusalMessage(error) ?? failure);
    }
  }
  if (failures.length > 0) {
    notifications.warning(
      `The show was saved, but some entry settings were not. ${failures.join(' ')} ${WHERE}`
    );
  }
  if (!anySaved) return;
  // The write went straight to the database: refresh this device's copy of the show and what reads it.
  void refresh.syncTable('shows').catch(() => undefined);
  const { queryClient } = refresh;
  void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
  void queryClient.invalidateQueries({ queryKey: showEntryMethodKey(showId) });
  void queryClient.invalidateQueries({ queryKey: classAvailabilityQueryKey(showId) });
  void queryClient.invalidateQueries({ queryKey: showQueryKeys.detail(showId) });
}

/** Offline the show row is not on the server yet, so say so rather than lose the choice silently. */
export function warnEntryAcceptanceNeedsConnection(notifications: Warn): void {
  const state = useWizardStore.getState();
  if (state.editBaselineJudgeIds !== null || isDefaultEntryAcceptance(state.entryAcceptance))
    return;
  notifications.warning(
    `The show was saved, but how it accepts entries and its waitlist need a connection. ${WHERE}`
  );
}
