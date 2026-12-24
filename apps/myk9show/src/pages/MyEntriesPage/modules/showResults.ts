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
import { dogLineClassWord } from './dogLineWords';
import { isAcceptedExpectedClass } from './showReviewCounts';
import { buildDogScopedResultModel } from './useResultReveal';

export type ClassResultState =
  /**
   * The result, as the class row says it: "Qualified, 0:52.40, 2nd of 14". `model` is its
   * result card once opened, so the row can offer it again ("Result card").
   */
  | { kind: 'result'; text: string; official: boolean; model?: ResultCardModel | undefined }
  /** A released result the exhibitor has not opened yet: the row offers the reveal. */
  | { kind: 'unseen'; model: ResultCardModel }
  | { kind: 'not-posted' };

export type ShowResultState =
  | ClassResultState
  /** A class the dog had no run in (withdrawn, pulled, waitlisted): its word, so it stays listed. */
  | { kind: 'not-run'; text: string };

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
): ClassResultState {
  // The owning dog's view of the order, so a second dog's card carries its own armband.
  const orderDog = order?.dogs.find(dog => dog.dogId === dogId);
  const model =
    revealEnabled && order && orderDog ? buildDogScopedResultModel(order, orderDog, cls) : null;
  if (model && !seen.has(model.releaseKey)) return { kind: 'unseen', model };
  const line = formatOwnResultLine({
    resultStatus: cls.resultStatus,
    searchTimeSeconds: cls.searchTimeSeconds,
    finalPlacement: cls.finalPlacement,
    resultsReleasedAt: cls.resultsReleasedAt,
    judgeSignedOffAt: cls.judgeSignedOffAt,
    ranCount: cls.classScoredCount,
  });
  return line
    ? { kind: 'result', text: line.text, official: !line.isPreliminary, model: model ?? undefined }
    : { kind: 'not-posted' };
}

/** A class that never ran, in the dog line's own words, as a finished show reads them. */
function notRunState(cls: MyShowClass): ShowResultState {
  const word = dogLineClassWord(cls);
  return {
    kind: 'not-run',
    text: word === 'pending review' ? 'review incomplete' : (word ?? 'did not run'),
  };
}

function buildDogs(
  group: MyShowGroup,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean
): ShowResultDog[] {
  const ordersById = new Map(group.orders.map(order => [order.id, order]));
  const trialLabels = new Set(
    group.dogs.flatMap(dog =>
      dog.classes.map(cls =>
        formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
      )
    )
  );
  const dogs: ShowResultDog[] = [];
  for (const { dogId, dogName, classes } of group.dogs) {
    if (classes.length === 0) continue;
    dogs.push({
      dogId,
      dogName,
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
        // Only a class the dog had a place in ran: a wait-list place or a withdrawn entry did not.
        state: isAcceptedExpectedClass(cls)
          ? classResultState(
              cls,
              ordersById.get(cls.orderId),
              dogId,
              seenResultReleaseKeys,
              revealEnabled
            )
          : notRunState(cls),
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
  if (!dogs.some(dog => dog.rows.some(row => row.state.kind !== 'not-run'))) return null;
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
  if (counts.length === 0) return `${showName}, results not posted yet`;
  // A count read from results the judge or secretary has not made final says so.
  const preliminary = rows.some(row => row.state.kind === 'result' && !row.state.official);
  return `${showName}, ${counts.join(', ')}${preliminary ? ' (preliminary)' : ''}`;
}
