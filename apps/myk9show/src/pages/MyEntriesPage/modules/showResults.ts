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
import { indexOrdersById, type MyShowClass, type MyShowGroup } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { classRowDisplay } from './classRowStatusText';
import { dogLineClassWord } from './dogLineWords';
import { showLastDayOf, type DayCheckInContext } from './dayCheckIn';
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
  /** A class with no score: the dog card row's own word (ABS, withdrawn, not run), so it stays. */
  | { kind: 'not-run'; text: string };

export interface ShowResultRow {
  key: string;
  className: string;
  /** "Trial 1 · Sat, Jan 16", or just the day when the show has one trial. */
  when: string;
  /** The class's own status ("qualified", "nq"), for the Past shows count. */
  resultStatus: string | null;
  /** Faults the judge recorded, when any, shown beside the result as the class row did. */
  faults?: number | undefined;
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

/**
 * A scored class reads its result; any other says the card row's own word (ABS, withdrawn).
 * Only the row's last fallback, "not run" (no outcome, no lifecycle end, no check-in state),
 * gives way to the entry's own unresolved state, in the dog line's words ("waitlisted",
 * "review incomplete"), so a class that never got in does not read as one that was skipped.
 */
function rowState(
  cls: MyShowClass,
  ctx: DayCheckInContext,
  result: () => ClassResultState
): ShowResultState {
  const display = classRowDisplay(cls, ctx);
  if (display.kind === 'result') return result();
  const text =
    display.kind === 'not-run' ? (dogLineClassWord(cls, true) ?? display.text) : display.text;
  return { kind: 'not-run', text };
}

function buildDogs(
  group: MyShowGroup,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean,
  now: Date
): ShowResultDog[] {
  const ordersById = indexOrdersById(group);
  // The dog card's own precedence decides each row (`classRowDisplay`): a recorded outcome
  // outranks the entry's lifecycle, and only a scored class is a result.
  const ctx = { now, ordersById, isPastShow: true };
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
        faults: cls.totalFaults != null && cls.totalFaults > 0 ? cls.totalFaults : undefined,
        state: rowState(cls, ctx, () =>
          classResultState(
            cls,
            ordersById[cls.orderId],
            dogId,
            seenResultReleaseKeys,
            revealEnabled
          )
        ),
      })),
    });
  }
  return dogs;
}

/**
 * A past show's classes with their results, or null when the show was cancelled, its details
 * cannot be read, or it lists no class.
 */
export function buildShowResults(
  group: MyShowGroup,
  seenResultReleaseKeys: ReadonlySet<string>,
  revealEnabled: boolean,
  now: Date = new Date()
): ShowResults | null {
  if (!group.showId || group.isShowCancelled || group.isShowUnreadable) return null;
  const dogs = buildDogs(group, seenResultReleaseKeys, revealEnabled, now);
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
 * It reads the show that ended last among those where a class was scored. A result still behind its
 * reveal is not counted or hinted at: the line says "results to open" instead. Null when no past
 * show had a class scored.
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
    // Only a show where a class was scored: one the dogs never ran in has nothing to report.
    const scored = results?.dogs.some(dog => dog.rows.some(row => row.state.kind !== 'not-run'));
    if (results && scored) latest = { at, results };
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
