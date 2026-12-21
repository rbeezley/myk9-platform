import { entryWindowPhase, resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { countdown } from '@/features/show-map/cockpit/entryStatusCardModel';
import { getTrialTimezone } from '@/features/registries';
import { getShowEntryDatesHref } from '@/components/shows/showEditRoutes';
import { associateShowTrials } from '@/pages/secretary/associateShowTrials';
import type { AttentionItem } from '@/hooks/useMyShows';
import type { Show } from '@/types/show-types';
import type { SyncableTrial } from '@/store/trial-store-types';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TWO_WEEKS_MS = 2 * WEEK_MS;

/**
 * The show's entry-window zone as the Upcoming card reads it (the zone stamped on the show, else
 * the first trial's), or null while it is not known: no stamp and no trial in hand. The card
 * additionally trusts the fallback zone once the trials sync has finished; this strip stays
 * silent there instead, since it has no sync signal per show.
 */
export function entryCloseZone(show: Show, trials: readonly SyncableTrial[]): string | null {
  if (show.entryWindowTimeZone) return show.entryWindowTimeZone;
  const first = associateShowTrials(trials, show.id)[0];
  return first ? getTrialTimezone(first) : null;
}

/**
 * MYK9-3315: "Entries close in N days" for an Upcoming show, read through the same window the
 * card and Entry Forms use (`resolveEntryWindow` + `entryWindowPhase`, in the show's zone, with
 * the inclusive closing minute). Only an open window says it: not-yet-open, closed, unset dates
 * and an unknown zone all say nothing. Within two weeks it shows; within a week it is urgent.
 */
export function buildEntryCloseItems(
  upcoming: readonly Show[],
  trials: readonly SyncableTrial[],
  now: Date
): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const show of upcoming) {
    const timeZone = entryCloseZone(show, trials);
    if (!timeZone) continue;
    const window = resolveEntryWindow(show, timeZone);
    if (!window.opensAt || !window.closesAt) continue;
    if (entryWindowPhase(window, now) !== 'open') continue;
    const left = window.closesAt.getTime() - now.getTime();
    if (left > TWO_WEEKS_MS) continue;
    const urgent = left <= WEEK_MS;
    items.push({
      showId: show.id,
      showName: show.name,
      kind: urgent ? 'urgent' : 'info',
      tier: urgent ? 'soon' : 'later',
      actionLabel: 'Review dates',
      text: countdown(window.closesAt, now, 'Closes').replace(/^Closes/, 'Entries close'),
      // MYK9-2837: straight to the closing date, where the date checks and change email apply.
      href: getShowEntryDatesHref(show.id),
    });
  }
  return items;
}
