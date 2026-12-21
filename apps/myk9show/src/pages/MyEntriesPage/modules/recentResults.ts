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
import { buildResultCardModel, buildResultCardVisibility } from '@/features/result-card';
import type { ResultCardModel } from '@/features/result-card';
import { formatOwnResultLine } from '@/features/result-card/ownResultLine';
import { isShowPastInTrialZones, showLastDayOf, showTrialZones } from './dayCheckIn';
import type { MyShowClass, MyShowGroup } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { formatShowHeaderDateRange } from './myShowHeaderFormat';
import { isExpectedClass } from './myShowLifecycle';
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

function rowState(
  cls: MyShowClass,
  order: MyEntry | undefined,
  dogName: string,
  seen: ReadonlySet<string>,
  revealEnabled: boolean
): RecentResultState {
  if (revealEnabled && order) {
    const model = buildResultCardModel({
      entry: { ...order, dogName, classes: [cls] },
      classEntry: cls,
      visibility: buildResultCardVisibility(cls),
    });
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

/**
 * The Results section's model, or null when no show ended in the last `days` days. With two
 * such shows, the one that ended last wins; the other stays under Past shows.
 */
export function buildRecentResults(
  groups: readonly MyShowGroup[],
  now: Date,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean,
  days: number = RECENT_RESULTS_DAYS
): RecentResultsModel | null {
  let latest: MyShowGroup | undefined;
  for (const group of groups) {
    if (!group.showId || group.isShowCancelled || group.isShowUnreadable) continue;
    if (!isRecentlyEnded(group, now, days)) continue;
    const lastDay = showLastDayOf(group)!;
    if (!latest || lastDay.getTime() > showLastDayOf(latest)!.getTime()) latest = group;
  }
  if (!latest) return null;

  const ordersById = new Map(latest.orders.map(order => [order.id, order]));
  const trialLabels = new Set(
    latest.dogs.flatMap(dog =>
      dog.classes.map(cls =>
        formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
      )
    )
  );
  const dogs: RecentResultDog[] = [];
  for (const dog of latest.dogs) {
    const rows = dog.classes.filter(isExpectedClass).map(cls => ({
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
      state: rowState(
        cls,
        ordersById.get(cls.orderId),
        dog.dogName,
        seenResultReleaseKeys,
        revealEnabled
      ),
    }));
    if (rows.length > 0) dogs.push({ dogId: dog.dogId, dogName: dog.dogName, rows });
  }
  if (dogs.length === 0) return null;
  return {
    showId: latest.showId,
    showName: latest.showName,
    dateRange: formatShowHeaderDateRange(latest.showDate, latest.showEndDate),
    dogs,
    hasPreliminary: dogs.some(dog =>
      dog.rows.some(row => row.state.kind === 'result' && !row.state.official)
    ),
  };
}
