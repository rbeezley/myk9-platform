import { useMemo } from 'react';
import { differenceInCalendarDays } from 'date-fns';
import { showDateRangeStatus, toLocalDate } from '@/utils/date-format';
import type { Show } from '@/types/show-types';
import { getShowEntryDatesHref } from '@/components/shows/showEditRoutes';
import { useCurrentDateKey } from '@/features/_shared/hooks/useCurrentDateKey';

export type ShowPhase = 'today' | 'upcoming' | 'draft' | 'past';

export interface AttentionItem {
  showId: string;
  showName?: string;
  kind: 'urgent' | 'info';
  /** Visual weight (MYK9-2971): a show running now, a close date within a week, or routine prep. Defaults from `kind`. */
  tier?: 'today' | 'soon' | 'later';
  /** Short verb for the row's action; omitted rows read as plain links. */
  actionLabel?: string;
  text: string;
  /** Route to navigate to when clicked */
  href: string;
  /** The in-place card that answers this item where it is shown (MYK9-2833); `href` stays its fallback. */
  choice?: 'review-entries';
}

export interface MyShowsBuckets {
  today: Show[];
  upcoming: Show[];
  draft: Show[];
  past: Show[];
  attentionNeeded: AttentionItem[];
}

// Sibling rule: `showsPaneGroupFor` (components/shows/browse/showsPaneGroups.ts) buckets the Shows
// list on the show's own calendar day; this one uses the viewer's. Keep the status rules in step.
function toPhase(show: Show, now: Date): ShowPhase {
  if (show.status === 'draft') return 'draft';
  // Terminal statuses win over the date range: a show a secretary has marked
  // completed or cancelled is over even if its dates still cover today, and
  // must not sit in the live list or be auto-opened by the ringside chooser
  // for the rest of its run.
  if (show.status === 'completed' || show.status === 'cancelled') return 'past';
  // A multi-day show is live for its whole start→end run, not just its first
  // day. Classifying on startDate alone dropped it into 'past' on day two,
  // removing it from the secretary's live list and the ringside chooser
  // mid-show (MYK9-306).
  // `endDate` falls back to `startDate` so a show missing one keeps its
  // single-day semantics rather than being read as never-ending.
  const dateStatus = showDateRangeStatus(show.startDate, show.endDate || show.startDate, now);
  if (dateStatus === 'active') return 'today';
  if (dateStatus === 'past') return 'past';
  // 'published' (entries open) or 'upcoming' (entries closed) — both go in upcoming
  return 'upcoming';
}

function buildAttentionItems(
  shows: Show[],
  phases: Map<string, ShowPhase>,
  now: Date
): AttentionItem[] {
  const items: AttentionItem[] = [];

  for (const show of shows) {
    const phase = phases.get(show.id);
    // One home per show (MYK9-957): setup and show-day work both happen there.
    const setupHref = `/shows/${show.id}`;
    const showDeskHref = `/shows/${show.id}`;

    if (show.status === 'draft') {
      items.push({
        showId: show.id,
        showName: show.name,
        kind: 'info',
        tier: 'later',
        actionLabel: 'Finish setup',
        text: 'Draft — complete setup before publishing',
        href: setupHref,
      });
      continue;
    }

    if (phase === 'today') {
      items.push({
        showId: show.id,
        showName: show.name,
        kind: 'urgent',
        tier: 'today',
        actionLabel: 'Open Show Desk',
        text: 'Happening today — check-in is open',
        href: showDeskHref,
      });
      continue;
    }

    if (phase === 'upcoming' && show.entryCloseDate) {
      const daysToClose = differenceInCalendarDays(toLocalDate(show.entryCloseDate), now);
      if (daysToClose >= 0 && daysToClose <= 14) {
        items.push({
          showId: show.id,
          showName: show.name,
          kind: daysToClose <= 7 ? 'urgent' : 'info',
          tier: daysToClose <= 7 ? 'soon' : 'later',
          actionLabel: 'Review dates',
          text: `Entries close in ${daysToClose} day${daysToClose === 1 ? '' : 's'}`,
          // MYK9-2837: straight to the closing date, where the date checks and change email apply.
          href: getShowEntryDatesHref(show.id),
        });
      }
    }
  }

  return items.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'urgent' ? -1 : 1));
}

export function useMyShows(shows: Show[]): MyShowsBuckets {
  const currentDateKey = useCurrentDateKey();
  return useMemo(() => {
    const now = toLocalDate(currentDateKey);
    now.setHours(12, 0, 0, 0);
    const phases = new Map(shows.map(s => [s.id, toPhase(s, now)]));

    const today: Show[] = [];
    const upcoming: Show[] = [];
    const draft: Show[] = [];
    const past: Show[] = [];

    for (const show of shows) {
      switch (phases.get(show.id)) {
        case 'today':
          today.push(show);
          break;
        case 'upcoming':
          upcoming.push(show);
          break;
        case 'draft':
          draft.push(show);
          break;
        case 'past':
          past.push(show);
          break;
      }
    }

    upcoming.sort((a, b) => a.startDate.localeCompare(b.startDate));
    draft.sort((a, b) => a.startDate.localeCompare(b.startDate));
    past.sort((a, b) => b.startDate.localeCompare(a.startDate));

    return {
      today,
      upcoming,
      draft,
      past,
      attentionNeeded: buildAttentionItems(shows, phases, now),
    };
  }, [shows, currentDateKey]);
}
