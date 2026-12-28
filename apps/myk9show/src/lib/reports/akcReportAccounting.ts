/**
 * MYK9-2718 / MYK9-2719: the one counting rule the paper reports share with the
 * AKC XML. `@myk9/secretary`'s `akcEntryOutcome` decides, for one entry, whether
 * it is a withdrawal, an absence, a starter or never in the class; a report row
 * is adapted into that function's input here, so the Secretary's Certification,
 * the Results Sheet and the Result Catalog cannot drift from the file the
 * secretary sends. Do not filter or count entries in a report by hand.
 */
import {
  classifyAKCEntryOutcome,
  parseAKCResultStatus,
  tallyAKCClass,
  type AKCClassTallies,
  type AKCEntryOutcome,
  type AKCOutcomeInput,
} from '@myk9/secretary';
import { isExpectedEntry } from '@/features/_shared/entryAccounting';
import { isSupersededMoveUpEntry } from '@/features/financial/moneyRoot';
import { isPendingEntryStatus } from '@/features/_shared/entryPendingStatus';
import type { ReportEntry } from './types';

/** The DQ placement sentinel older rows still carry (see `getPlacementText`). */
const DQ_PLACEMENT = 10000;

type OutcomeFields = Pick<
  ReportEntry,
  'resultText' | 'entryStatus' | 'checkInStatus' | 'finalPlacement' | 'leftBeforeAcceptance'
>;

/** Report rows spell a qualifying result 'Q' / 'q' as well as 'qualified'. */
function reportResultStatus(resultText: string | null): AKCOutcomeInput['resultStatus'] {
  const text = resultText?.trim().toLowerCase();
  if (text === 'q') return 'qualified';
  if (text === 'dq') return 'disqualified';
  return parseAKCResultStatus(text);
}

/** Adapt a report row to the shape the AKC formatter classifies. */
export function toAkcOutcomeInput(entry: OutcomeFields): AKCOutcomeInput {
  const placement = entry.finalPlacement == null ? null : Number(entry.finalPlacement);
  const resultStatus = reportResultStatus(entry.resultText);
  return {
    // Only a row with NO stored result falls back to the legacy marker; 'pending' does not.
    resultStatus:
      resultStatus === null && placement === DQ_PLACEMENT ? 'disqualified' : resultStatus,
    entryStatus: entry.entryStatus ?? null,
    checkInStatus: entry.checkInStatus,
    finalPlacement: placement == null || Number.isNaN(placement) ? null : placement,
    leftBeforeAcceptance: entry.leftBeforeAcceptance === true,
  };
}

export function reportEntryOutcome(entry: OutcomeFields): AKCEntryOutcome {
  return classifyAKCEntryOutcome(toAkcOutcomeInput(entry));
}

/** Withdrawn, scratched, pulled or absent: whatever score the row still holds is not a run. */
export function didNotRun(entry: OutcomeFields): boolean {
  const outcome = reportEntryOutcome(entry);
  return outcome === 'withdrawn' || outcome === 'absent';
}

/** True when the XML's `numQualifying` counts this run. */
export function isQualifyingReportEntry(entry: OutcomeFields): boolean {
  const outcome = reportEntryOutcome(entry);
  return outcome === 'qualified' || outcome === 'placed';
}

/**
 * MYK9-2703: an entry nobody has accepted is not in the class, so it is neither a run nor an NQ,
 * in the XML or on paper. Any recorded result or day-of check-in state means the dog was in the
 * class and keeps its row: dropping a scored or absent dog is the one direction a re-send cannot
 * undo.
 */
export function isWaitingForReview(entry: OutcomeFields): boolean {
  // The Entries review lane's own rule: in-ring and absent dogs are not pending here.
  if (!isPendingEntryStatus(entry.entryStatus)) return false;
  const result = toAkcOutcomeInput(entry).resultStatus;
  if (result != null && result !== 'pending') return false;
  const checkIn = (entry.checkInStatus ?? '').trim().toLowerCase();
  return checkIn === '' || checkIn === 'no-status';
}

/**
 * True when the AKC XML lists this dog. A held entry (awaiting a registration
 * number, MYK9-1162) is also left off paper until the number exists.
 */
export function isListedOnReport(
  entry: OutcomeFields & Pick<ReportEntry, 'awaitingRegistrationNumber'>
): boolean {
  return (
    entry.awaitingRegistrationNumber !== true &&
    !isWaitingForReview(entry) &&
    reportEntryOutcome(entry) !== 'excluded'
  );
}

/**
 * MYK9-317: an entry the club owes a recording fee for, "entered at closing" on the AKC Trial
 * Secretary Report and counted on the UKC Trial Report. The same rows the certification page and
 * the XML count (before their withdrawal line): an entry nobody accepted (declined, draft, unpaid,
 * lapsed, still waiting for review, or waitlisted) never held a place in the class, so it is not
 * billed. Withdrawn, scratched and absent dogs held an accepted entry and stay counted (MYK9-445,
 * MYK9-2721), except one that left before anyone accepted it (MYK9-3567). The superseded `moved`
 * half of a move-up is one entry recorded in two rows, so it is never counted, even when it carries
 * a result (MYK9-639).
 */
export function isEntryAtClosing(entry: OutcomeFields): boolean {
  if (isSupersededMoveUpEntry(entry)) return false;
  return !isWaitingForReview(entry) && reportEntryOutcome(entry) !== 'excluded';
}

/** The rows a report lists: everything the XML lists. */
export function listedReportEntries<
  T extends OutcomeFields & Pick<ReportEntry, 'awaitingRegistrationNumber'>,
>(entries: readonly T[]): T[] {
  return entries.filter(isListedOnReport);
}

/**
 * numEntries / numStarters / numWithdrawals / numQualifying, exactly as the XML computes them.
 * Takes every row it is given: a held entry (awaiting a registration number) is in the
 * submission, so a certification tallies it; run-list reports drop held rows with
 * `listedReportEntries` before calling this.
 */
export function tallyReportEntries(
  entries: ReadonlyArray<OutcomeFields & Pick<ReportEntry, 'awaitingRegistrationNumber'>>
): AKCClassTallies {
  return tallyAKCClass(entries.filter(entry => !isWaitingForReview(entry)).map(toAkcOutcomeInput));
}

/**
 * MYK9-2721: the pre-show rule. A dog the show no longer expects to run (withdrawn, scratched,
 * pulled, absent, not accepted, or the superseded `moved` half of a move-up) is left out of
 * every list and total on the Catalog, Judge's Schedule, Entry Counts and entry/transfer forms.
 * It is `isExpectedEntry`, the same rule the server's class rollup and the run lists use.
 */
export function isLiveEntry(entry: {
  entryStatus?: string | null | undefined;
  checkInStatus?: string | null | undefined;
}): boolean {
  return isExpectedEntry({
    entryStatus: entry.entryStatus ?? undefined,
    checkInStatus: entry.checkInStatus ?? undefined,
  });
}

/** The rows a pre-show report lists and counts. */
export function liveReportEntries<
  T extends { entryStatus?: string | null | undefined; checkInStatus?: string | null | undefined },
>(entries: readonly T[]): T[] {
  return entries.filter(isLiveEntry);
}
