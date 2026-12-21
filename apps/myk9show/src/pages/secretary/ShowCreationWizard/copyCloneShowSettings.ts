/**
 * MYK9-3271: a cloned show copies its source show's Venue & policies settings (Richard,
 * 2026-12-20): venue Wi-Fi, withdrawal policy, day-of entries, the class change switches, the
 * "This show uses" switches and, through copyCloneWaiverPicks, the club waivers. The venue pin
 * rides the clone snapshot itself (cloneFromShow.ts). These settings are online-only columns the
 * create RPC does not take, so they are copied right after the create, like the waivers.
 *
 * Wi-Fi is copied only while the new show keeps the source's club and Location: it belongs to
 * the venue. Dates (withdrawal cutoff, early discount end) are never copied.
 */
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { useWizardStore } from '@/store/wizardStore';
import {
  buildCloneSettingsCopy,
  CLONE_SETTINGS_SOURCE_COLUMNS,
  type CloneSettingsSource,
  type CloneVisibilitySource,
} from '@/components/shows/wizard/steps/cloneFromShow';
import {
  dayOfEntryProblemFromHint,
  dayOfEntryProblemText,
} from '@/features/dayOfEntry/dayOfEntryRule';
import { knownShowRequiresWaivers } from '@/features/waivers/knownShowWaivers';
import { cloneSourceShowId, copyCloneWaiverPicks } from './copyCloneWaiverPicks';

type Warn = { warning: (message: string) => void };

interface CloneSettingsTarget {
  showId: string;
  clubId: string;
  location: string;
}

const EDIT_HINT = 'Set them in Edit show, Venue & policies.';

async function readSource(
  sourceShowId: string
): Promise<{ show: CloneSettingsSource; visibility: CloneVisibilitySource | null }> {
  const [showRead, visibilityRead] = await Promise.all([
    supabase.from('shows').select(CLONE_SETTINGS_SOURCE_COLUMNS).eq('id', sourceShowId).single(),
    supabase
      .from('show_visibility_settings')
      .select('self_checkin_enabled, results_private')
      .eq('show_id', sourceShowId)
      .maybeSingle(),
  ]);
  if (showRead.error) throw showRead.error;
  if (visibilityRead.error) throw visibilityRead.error;
  return {
    show: showRead.data as CloneSettingsSource,
    visibility: visibilityRead.data ?? null,
  };
}

/** Day-of entries are written alone: the database refuses them while the close does not fit. */
async function copyDayOfEntries(showId: string, notifications: Warn): Promise<void> {
  const { error } = await supabase
    .from('shows')
    .update({ accepts_day_of_entries: true })
    .eq('id', showId)
    .select('id')
    .single();
  if (!error) return;
  const problem = dayOfEntryProblemFromHint((error as { hint?: unknown }).hint);
  notifications.warning(
    problem
      ? `Day-of entries were on for the show you cloned, but not for this one yet. ${dayOfEntryProblemText(problem)} Then turn them on in Edit show, Venue & policies.`
      : `Day-of entries were on for the show you cloned, but could not be turned on for this one. Turn them on in Edit show, Venue & policies.`
  );
}

async function copySettings(
  sourceShowId: string,
  target: CloneSettingsTarget,
  notifications: Warn
): Promise<void> {
  try {
    const source = await readSource(sourceShowId);
    const copy = buildCloneSettingsCopy(source.show, source.visibility, target);
    // An UPDATE the shows policy filters out returns no error and no row: ask for the row back.
    const { error } = await supabase
      .from('shows')
      .update(copy.showUpdate)
      .eq('id', target.showId)
      .select('id')
      .single();
    if (error) throw error;
    if (copy.visibility) {
      const { error: visibilityError } = await supabase.from('show_visibility_settings').upsert(
        {
          show_id: target.showId,
          self_checkin_enabled: copy.visibility.self_checkin_enabled,
          results_private: copy.visibility.results_private,
          // Recorded as the row's editor, as the Venue & policies switches do.
          updated_by: (await supabase.auth.getSession()).data.session?.user?.id ?? null,
        },
        { onConflict: 'show_id' }
      );
      if (visibilityError) throw visibilityError;
    }
    if (copy.acceptsDayOfEntries) await copyDayOfEntries(target.showId, notifications);
  } catch (error) {
    logger.warn('Copying venue and policy settings to a cloned show failed', 'wizard', {
      error: error instanceof Error ? error.message : String(error),
    });
    notifications.warning(
      `The show was saved, but its venue and policy settings could not be copied from the show you cloned. ${EDIT_HINT}`
    );
  }
}

/** After an online create: copy the source show's Venue & policies settings and club waivers. */
export async function copyCloneShowSettings(newShowId: string, notifications: Warn): Promise<void> {
  const sourceShowId = cloneSourceShowId();
  if (!sourceShowId) return;
  // The draft still holds the saved show here (the wizard resets after the copy): the club and
  // Location it was saved with decide whether the source's Wi-Fi is this venue's Wi-Fi.
  const { clubId, location } = useWizardStore.getState().show;
  await copySettings(sourceShowId, { showId: newShowId, clubId, location }, notifications);
  await copyCloneWaiverPicks(newShowId, notifications);
}

/** Offline the new show is not on the server yet, so nothing can be copied to it: say so. */
export function warnCloneSettingsNeedConnection(
  notifications: Warn,
  /** The wizard's edit target: an edit of an existing show is never a clone. */
  editMode?: { showId?: string | null | undefined } | null
): void {
  if (editMode?.showId) return;
  const sourceShowId = cloneSourceShowId();
  if (!sourceShowId) return;
  const what =
    knownShowRequiresWaivers(sourceShowId) === true
      ? 'venue and policy settings and club waivers'
      : 'venue and policy settings';
  notifications.warning(
    `The ${what} of the show you cloned can only be copied online. ${EDIT_HINT}`
  );
}
