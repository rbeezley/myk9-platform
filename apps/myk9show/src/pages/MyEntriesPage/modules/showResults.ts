/**
 * A past show's results on My Shows (MYK9-3433 step 6, absorbing MYK9-3294's Results section):
 * each dog's result in every class it ran, read from the same rows and the same one-sentence
 * result as the class rows (`formatOwnResultLine`), so the two never disagree. A result still
 * behind the "New result" reveal is never spoiled, here or in the Past shows summary.
 *
 * @module MyEntriesPage/modules/showResults
 */

import { formatTrialLabel } from '@myk9/core';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import type { ResultCardModel } from '@/features/result-card';
import { formatOwnResultLine } from '@/features/result-card/ownResultLine';
import { showLastDayOf } from './dayCheckIn';
import type { MyShowClass, MyShowGroup } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { isAcceptedExpectedClass } from './showReviewCounts';
import { buildDogScopedResultModel } from './useResultReveal';

export type ShowResultState =
  /** The result, as the class row says it: "Qualified, 0:52.40, 2nd of 14". */
  | { kind: 'result'; text: string; official: boolean }
  /** A released result the exhibitor has not opened yet: the row offers the reveal. */
  | { kind: 'unseen'; model: ResultCardModel }
  | { kind: 'not-posted' };

export interface ShowResultRow {
  key: string;
  className: string;
  /** "Trial 1 · Sat, Jan 16", or just the day when the show has one trial. */
  when: string;
  /** The class's own status ("qualified", "nq"), for the Past shows count. */
  resultStatus: string | null;
  state: ShowResultState;
}

export interface ShowResultDog {
  dogId: string;
  dogName: string;
  rows: ShowResultRow[];
}

export interface ShowResults {
  showId: string;
  showName: string;
  dogs: ShowResultDog[];
  /** Some posted result is not final yet (the judge has not signed off or it is unreleased). */
  hasPreliminary: boolean;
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
): ShowResultState {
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

function buildDogs(
  group: MyShowGroup,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean
): ShowResultDog[] {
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
  const dogs: ShowResultDog[] = [];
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
        resultStatus: cls.resultStatus ?? null,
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
 * A past show's results, or null when there is nothing to list: no class ran (all withdrawn,
 * waitlisted or under review), the show was cancelled, or its details cannot be read.
 */
export function buildShowResults(
  group: MyShowGroup,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean
): ShowResults | null {
  if (!group.showId || group.isShowCancelled || group.isShowUnreadable) return null;
  const dogs = buildDogs(group, seenResultReleaseKeys, revealEnabled);
  if (dogs.length === 0) return null;
  return {
    showId: group.showId,
    showName: group.showName,
    dogs,
    hasPreliminary: dogs.some(dog =>
      dog.rows.some(row => row.state.kind === 'result' && !row.state.official)
    ),
  };
}

/**
 * The Past shows summary's latest result: "Red River Scent Days, Willow qualified in 2 of 3".
 * It reads the show that ended last among those where a class ran. A result still behind its
 * reveal is not counted or hinted at: the line says "results to open" instead. Null when no past
 * show had a class run.
 */
export function latestResultSummary(
  pastGroups: readonly MyShowGroup[],
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean
): string | null {
  let latest: { at: number; results: ShowResults } | undefined;
  for (const group of pastGroups) {
    const at = showLastDayOf(group)?.getTime() ?? Number.MIN_SAFE_INTEGER;
    if (latest && at <= latest.at) continue;
    const results = buildShowResults(group, seenResultReleaseKeys, revealEnabled);
    if (results) latest = { at, results };
  }
  if (!latest) return null;
  const { showName, dogs } = latest.results;
  const rows = dogs.flatMap(dog => dog.rows);
  if (rows.some(row => row.state.kind === 'unseen')) return `${showName}, results to open`;
  const counts = dogs.flatMap(dog => {
    const posted = dog.rows.filter(row => row.state.kind === 'result');
    if (posted.length === 0) return [];
    const qualified = posted.filter(row => row.resultStatus === 'qualified').length;
    return [`${dog.dogName} qualified in ${qualified} of ${posted.length}`];
  });
  return counts.length > 0
    ? `${showName}, ${counts.join(', ')}`
    : `${showName}, results not posted yet`;
}
