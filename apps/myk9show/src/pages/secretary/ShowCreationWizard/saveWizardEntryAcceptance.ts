import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { useWizardStore } from '@/store/wizardStore';
import { isDefaultEntryAcceptance } from '@/store/wizardStore.entryAcceptance';

type Warn = { warning: (message: string) => void };

const FAILED =
  'The show was saved, but how it accepts entries and its waitlist could not be saved. Set them in Edit show, on the Waitlist & draw tab.';

/**
 * Write the Limits step's entry method and waitlist choices to a NEW show (MYK9-3185). Nothing is
 * written when the secretary left them at the defaults. An edit draft (Add trials / Add classes)
 * never writes them. Exactly one updated row counts as saved: a permission refusal can come back as
 * success with no row changed.
 */
export async function saveAndReportEntryAcceptance(
  showId: string,
  notifications: Warn
): Promise<void> {
  const state = useWizardStore.getState();
  if (state.editBaselineJudgeIds !== null) return;
  const choice = state.entryAcceptance;
  if (!choice || isDefaultEntryAcceptance(choice)) return;
  try {
    const { data, error } = await supabase
      .from('shows')
      .update({
        entry_method: choice.entryMethod,
        allow_waitlist: choice.allowWaitlists,
        waitlist_limit: choice.allowWaitlists ? choice.waitlistLimit : null,
      })
      .eq('id', showId)
      .select('id');
    if (error) throw error;
    if (data?.length !== 1) throw new Error('The entry settings were not saved');
  } catch (error) {
    logger.warn('Failed to save the wizard entry settings', 'wizard', {
      error: error instanceof Error ? error.message : String(error),
    });
    notifications.warning(FAILED);
  }
}

/** Offline the show row is not on the server yet, so say so rather than lose the choice silently. */
export function warnEntryAcceptanceNeedsConnection(notifications: Warn): void {
  const state = useWizardStore.getState();
  if (state.editBaselineJudgeIds !== null || isDefaultEntryAcceptance(state.entryAcceptance))
    return;
  notifications.warning(
    'The show was saved, but how it accepts entries and its waitlist need a connection. Set them in Edit show, on the Waitlist & draw tab.'
  );
}
