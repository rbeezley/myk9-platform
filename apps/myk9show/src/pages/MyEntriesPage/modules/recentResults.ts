/**
 * My Shows' Results section (MYK9-3294 phase 6): the most recent show that has ended, for a few
 * days after it, with each dog's result in every class it ran. It reads the same rows and the
 * same one-sentence result as the show card's class rows (`formatOwnResultLine`), so the two
 * never disagree, and a result still behind the "New result" reveal is never spoiled here.
 *
 * @module MyEntriesPage/modules/recentResults
 */

import { formatTrialLabel } from '@myk9/core';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import type { ResultCardModel } from '@/features/result-card';
import { formatOwnResultLine } from '@/features/result-card/ownResultLine';
import { isShowPastInTrialZones, showLastDayOf, showTrialZones } from './dayCheckIn';
import type { MyShowClass, MyShowGroup } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { formatShowHeaderDateRange } from './myShowHeaderFormat';
import { isAcceptedExpectedClass } from './showReviewCounts';
import { buildDogScopedResultModel } from './useResultReveal';
import { isLastDayPastInZones } from './showPastInZones';

/** Days after a show's last day that its results stay at the top of My Shows. */
export const RECENT_RESULTS_DAYS = 7;

export type RecentResultState =
  /** The result, as the class row says it: "Qualified, 0:52.40, 2nd of 14". */
  | { kind: 'result'; text: string; official: boolean }
  /** A released result the exhibitor has not opened yet: the section offers the reveal. */
  | { kind: 'unseen'; model: ResultCardModel }
  | { kind: 'not-posted' };

export interface RecentResultRow {
  key: string;
  className: string;
  /** "Trial 1 · Sat, Jan 16", or just the day when the show has one trial. */
  when: string;
  state: RecentResultState;
}

export interface RecentResultDog {
  dogId: string;
  dogName: string;
  rows: RecentResultRow[];
}

export interface RecentResultsModel {
  showId: string;
  showName: string;
  dateRange: string;
  dogs: RecentResultDog[];
  /** Some posted result is not final yet (the judge has not signed off or it is unreleased). */
  hasPreliminary: boolean;
}

function addCalendarDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Ended, and still within the window, in every trial's own zone. */
function isRecentlyEnded(group: MyShowGroup, now: Date, days: number): boolean {
  if (!isShowPastInTrialZones(group, now)) return false;
  const lastDay = showLastDayOf(group);
  if (!lastDay) return false;
  return !isLastDayPastInZones(addCalendarDays(lastDay, days), showTrialZones(group), now);
}

/**
 * One class's result as My Shows shows it: the "New result" reveal while a released result is
 * unopened, else the class row's own sentence, else not posted. Today and Results both use it.
 */
export function classResultState(
  cls: MyShowClass,
  order: MyEntry | undefined,
  dogId: string,
  seen: ReadonlySet<string>,
  revealEnabled: boolean
): RecentResultState {
  // The owning dog's view of the order, so a second dog's card carries its own armband.
  const orderDog = order?.dogs.find(dog => dog.dogId === dogId);
  if (revealEnabled && order && orderDog) {
    const model = buildDogScopedResultModel(order, orderDog, cls);
    if (model && !seen.has(model.releaseKey)) return { kind: 'unseen', model };
  }
  const line = formatOwnResultLine({
    resultStatus: cls.resultStatus,
    searchTimeSeconds: cls.searchTimeSeconds,
    finalPlacement: cls.finalPlacement,
    resultsReleasedAt: cls.resultsReleasedAt,
    judgeSignedOffAt: cls.judgeSignedOffAt,
    ranCount: cls.classScoredCount,
  });
  return line
    ? { kind: 'result', text: line.text, official: !line.isPreliminary }
    : { kind: 'not-posted' };
}

function buildRows(
  group: MyShowGroup,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean
): RecentResultDog[] {
  const ordersById = new Map(group.orders.map(order => [order.id, order]));
  // Only classes the dog had a place in: a wait-list place or an entry still under review never ran.
  const accepted = group.dogs.map(dog => ({
    dog,
    classes: dog.classes.filter(isAcceptedExpectedClass),
  }));
  const trialLabels = new Set(
    accepted.flatMap(({ classes }) =>
      classes.map(cls => formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber }))
    )
  );
  const dogs: RecentResultDog[] = [];
  for (const { dog, classes } of accepted) {
    if (classes.length === 0) continue;
    dogs.push({
      dogId: dog.dogId,
      dogName: dog.dogName,
      rows: classes.map(cls => ({
        key: cls.id,
        className: cls.name,
        when: [
          trialLabels.size > 1
            ? formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
            : null,
          cls.trialDate ? formatWeekdayMonthDay(cls.trialDate) : null,
        ]
          .filter(Boolean)
          .join(' · '),
        state: classResultState(
          cls,
          ordersById.get(cls.orderId),
          dog.dogId,
          seenResultReleaseKeys,
          revealEnabled
        ),
      })),
    });
  }
  return dogs;
}

/**
 * The Results section's model, or null when no show the exhibitor's dogs ran in ended in the
 * last `days` days. With two such shows, the one that ended last wins; the other stays under
 * Past shows. A show with no accepted class is skipped, so it never hides an earlier one.
 */
export function buildRecentResults(
  groups: readonly MyShowGroup[],
  now: Date,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean,
  days: number = RECENT_RESULTS_DAYS
): RecentResultsModel | null {
  let latest: { group: MyShowGroup; lastDay: Date; dogs: RecentResultDog[] } | undefined;
  for (const group of groups) {
    if (!group.showId || group.isShowCancelled || group.isShowUnreadable) continue;
    if (!isRecentlyEnded(group, now, days)) continue;
    const lastDay = showLastDayOf(group);
    if (!lastDay || (latest && lastDay.getTime() <= latest.lastDay.getTime())) continue;
    const dogs = buildRows(group, seenResultReleaseKeys, revealEnabled);
    if (dogs.length > 0) latest = { group, lastDay, dogs };
  }
  if (!latest) return null;
  const { group, dogs } = latest;
  return {
    showId: group.showId,
    showName: group.showName,
    dateRange: formatShowHeaderDateRange(group.showDate, group.showEndDate),
    dogs,
    hasPreliminary: dogs.some(dog =>
      dog.rows.some(row => row.state.kind === 'result' && !row.state.official)
    ),
  };
}
