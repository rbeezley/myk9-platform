/**
 * My Shows' discovery lists (MYK9-3294 phase 6): when the exhibitor has no upcoming entries,
 * the shows at clubs they follow that take entries now, and those whose entries open soon. It
 * reads the same shows Find Shows lists and places each window with the same moments the server
 * uses (`entryWindowMoment`), so a mail-in show that is open counts as open too.
 *
 * @module MyEntriesPage/modules/followedClubShows
 */

import type { Show } from '@/types/show-types';
import type { UserEntriesSource } from '@/services/database/entries/userEntriesRead';
import type { EntryStatusFilter, EntryTabFilter } from './my-entries-types';
import { toLocalDate } from '@/utils/date-format';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import {
  entryWindowPhase,
  formatEntryMoment,
  resolveEntryWindow,
} from '@/features/_shared/entryWindowMoment';
import { isPublicShowStatus } from '@/features/payments/onlineEntryGate';
import { isShowPastInTrialZones } from './dayCheckIn';
import type { MyShowGroup } from './groupEntriesByShow';
import { formatShowHeaderDateRange } from './myShowHeaderFormat';

/** At most this many shows in each list; Find Shows has the rest. */
export const FOLLOWED_SHOWS_LIMIT = 5;

export interface FollowedClubShow {
  showId: string;
  showName: string;
  /** "Heartland Scent Work Club · Sat–Sun, Mar 6–7 · Kansas City, MO" */
  details: string;
  /** "Entries close Feb 20, 2027 at 11:59 PM" or "Entries open Feb 1, 2027 at 8:00 AM" */
  window: string;
}

export interface FollowedClubShows {
  openNow: FollowedClubShow[];
  openingSoon: FollowedClubShow[];
}

function place(show: Show): string {
  const cityState = [show.city, show.state].filter(Boolean).join(', ');
  return cityState || show.location || '';
}

function toRow(show: Show, window: string): FollowedClubShow {
  const dates = show.startDate
    ? formatShowHeaderDateRange(
        toLocalDate(show.startDate),
        show.endDate ? toLocalDate(show.endDate) : undefined
      )
    : '';
  return {
    showId: show.id,
    showName: show.name,
    details: [show.clubName || show.organization, dates, place(show)].filter(Boolean).join(' · '),
    window,
  };
}

/**
 * The followed clubs' shows, split by entry window. Only public shows with a set window: a draft
 * in the replica (a secretary's or judge's), a closed or cancelled show, and a show the exhibitor
 * already entered (`excludeShowIds`) are left out.
 */
export function buildFollowedClubShows(
  shows: readonly Show[],
  followedClubIds: ReadonlySet<string>,
  excludeShowIds: ReadonlySet<string>,
  now: Date
): FollowedClubShows {
  const open: Array<{ show: Show; at: number; window: string }> = [];
  const soon: Array<{ show: Show; at: number; window: string }> = [];
  for (const show of shows) {
    if (!show.clubId || !followedClubIds.has(show.clubId) || excludeShowIds.has(show.id)) continue;
    if (!isPublicShowStatus(show.status) || !show.entryOpenDate || !show.entryCloseDate) continue;
    const zone = show.entryWindowTimeZone ?? getEntryWindowTimezone(show.trials);
    const window = resolveEntryWindow(show, zone);
    if (!window.opensAt || !window.closesAt) continue;
    const phase = entryWindowPhase(window, now);
    if (phase === 'open') {
      open.push({
        show,
        at: window.closesAt.getTime(),
        window: `Entries close ${formatEntryMoment(window.closeDay, window.closeTime, 'short')}`,
      });
    } else if (phase === 'not_yet_open') {
      soon.push({
        show,
        at: window.opensAt.getTime(),
        window: `Entries open ${formatEntryMoment(window.openDay, window.openTime, 'short')}`,
      });
    }
  }
  const rows = (list: typeof open) =>
    list
      .sort((a, b) => a.at - b.at)
      .slice(0, FOLLOWED_SHOWS_LIMIT)
      .map(({ show, window }) => toRow(show, window));
  return { openNow: rows(open), openingSoon: rows(soon) };
}

/**
 * True while any show the exhibitor entered has not ended. A show we cannot read is counted as
 * upcoming, so the page never says "no upcoming entries" about rows it could not judge.
 */
export function hasUpcomingShow(groups: readonly MyShowGroup[], now: Date): boolean {
  return groups.some(
    group =>
      group.isShowUnreadable || (!group.isShowCancelled && !isShowPastInTrialZones(group, now))
  );
}

export interface DiscoveryGate {
  source: UserEntriesSource;
  selectedTab: EntryTabFilter;
  selectedStatus: EntryStatusFilter;
  hasWaitlistPositions: boolean;
  mayHaveDrawRequests: boolean;
}

/**
 * Whether My Shows may say "no upcoming entries" and offer shows: only on a read the server
 * confirmed (an offline replica may be missing a newer entry), with no filter narrowing the page,
 * and no wait-list place or draw request, which are standing the entry rows do not show.
 */
export function isDiscoveryAllowed(gate: DiscoveryGate): boolean {
  return (
    (gate.source === 'confirmed' || gate.source === 'confirmed-move-up-link-unavailable') &&
    gate.selectedTab === 'all' &&
    gate.selectedStatus === 'any' &&
    !gate.hasWaitlistPositions &&
    !gate.mayHaveDrawRequests
  );
}
