/**
 * MYK9-3064 (part 3b-2): a cloned show copies the club waivers its source show requires (Richard,
 * 2026-12-15). The picks live in show_waivers, which exist only once the new show does, so they
 * are copied after the create, like the judge-day limits. Never anyone's acceptance: the new show
 * starts with none. A retired waiver cannot be picked for a new show, so it is left out and named.
 */
import { joinTitles } from '@/features/waivers/clubWaivers';
import { rememberShowRequiresWaivers } from '@/features/waivers/knownShowWaivers';
import { logger } from '@/services/LoggingService';
import { useWizardStore } from '@/store/wizardStore';

type Warn = { warning: (message: string) => void };

const EDIT_HINT = 'Pick them in Edit show, Venue, rules & features.';

/**
 * The source show this new show was cloned from, or null. Read from the draft itself, which
 * keeps it on this device, so a cloned draft resumed after a reload still copies its waivers.
 */
export function cloneSourceShowId(): string | null {
  const { cloneSourceShowId: sourceShowId, editBaselineJudgeIds } = useWizardStore.getState();
  // An edit draft (Add trials / Add classes) is never a new show.
  if (editBaselineJudgeIds !== null) return null;
  return sourceShowId ?? null;
}

export async function copyCloneWaiverPicks(newShowId: string, notifications: Warn): Promise<void> {
  const sourceShowId = cloneSourceShowId();
  if (!sourceShowId) return;
  try {
    // Online-only, so the library code is downloaded on first use (ON_DEMAND_CHUNKS); a failed
    // download is a failed copy, warned about below.
    const { fetchClubWaiverLibrary, setShowWaivers } =
      await import('@/features/waivers/clubWaiverLibrary');
    const library = await fetchClubWaiverLibrary(sourceShowId);
    if (!library.available) return;
    const required = library.waivers.filter(waiver => waiver.requiredHere);
    const retired = required.filter(waiver => waiver.retired);
    const keep = required.filter(waiver => !waiver.retired);
    if (keep.length > 0) {
      await setShowWaivers(
        newShowId,
        keep.map(waiver => waiver.waiverId)
      );
      rememberShowRequiresWaivers(newShowId, true);
    }
    if (retired.length > 0) {
      notifications.warning(
        `${joinTitles(retired)} ${retired.length === 1 ? 'was' : 'were'} not copied to the new show because ${retired.length === 1 ? 'it is' : 'they are'} retired.`
      );
    }
  } catch (error) {
    logger.warn('Copying club waivers to a cloned show failed', 'wizard', {
      error: error instanceof Error ? error.message : String(error),
    });
    notifications.warning(
      `The show was saved, but its club waivers could not be copied from the show you cloned. ${EDIT_HINT}`
    );
  }
}
