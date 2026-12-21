import { entryWindowPhase, resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { entriesCloseText } from './showEntryWindowChip';
import { resolveShowEntryZone } from './showEntryZone';
import { getShowEntryDatesHref } from '@/components/shows/showEditRoutes';
import { associateShowTrials } from '@/pages/secretary/associateShowTrials';
import type { AttentionItem } from '@/hooks/useMyShows';
import type { Show } from '@/types/show-types';
import type { SyncableTrial } from '@/store/trial-store-types';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TWO_WEEKS_MS = 2 * WEEK_MS;

/**
 * MYK9-3315: "Entries close in N days" for an Upcoming show, read through the same window the
 * card and Entry Forms use (`resolveEntryWindow` + `entryWindowPhase`, in the show's zone, with
 * the inclusive closing minute). Only an open window says it: not-yet-open, closed, unset dates
 * and an unknown zone all say nothing. Within two weeks it shows; within a week it is urgent.
 */
export function buildEntryCloseItems(
  upcoming: readonly Show[],
  trials: readonly SyncableTrial[],
  now: Date,
  trialsReady = false
): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const show of upcoming) {
    // One bad show (an unreadable zone or date) must never take the dashboard down.
    try {
      const item = entryCloseItem(show, trials, now, trialsReady);
      if (item) items.push(item);
    } catch {
      continue;
    }
  }
  return items;
}

function entryCloseItem(
  show: Show,
  trials: readonly SyncableTrial[],
  now: Date,
  trialsReady: boolean
): AttentionItem | null {
  const firstTrial = associateShowTrials(trials, show.id)[0];
  const timeZone = resolveShowEntryZone(show.entryWindowTimeZone, firstTrial, trialsReady);
  if (!timeZone) return null;
  const window = resolveEntryWindow(show, timeZone);
  // Both sides, exactly as Entry Forms' status card: one date alone is "Set when entries open
  // and close", so a close-only show is not telling exhibitors anything yet.
  if (!window.opensAt || !window.closesAt) return null;
  if (entryWindowPhase(window, now) !== 'open') return null;
  const left = window.closesAt.getTime() - now.getTime();
  if (left > TWO_WEEKS_MS) return null;
  const urgent = left <= WEEK_MS;
  return {
    showId: show.id,
    showName: show.name,
    kind: urgent ? 'urgent' : 'info',
    tier: urgent ? 'soon' : 'later',
    actionLabel: 'Review dates',
    text: entriesCloseText(window.closesAt, now),
    // MYK9-2837: straight to the closing date, where the date checks and change email apply.
    href: getShowEntryDatesHref(show.id),
  };
}
