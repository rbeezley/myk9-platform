import { isCompletedStatus, needsCascade } from '@/features/show-closeout/closeoutStatus';
import {
  calculateWhatIsLeft,
  type ScoreChangeRead,
  type WhatIsLeftInput,
} from '@/features/show-closeout/whatIsLeft';
import {
  RELEASE_FAILED_TEXT,
  RELEASE_LOADING_TEXT,
  type CloseConcern,
} from '@/features/show-closeout/closeConcerns';
import type { ResultsTabReadState } from '@/features/results-tab/useResultsTabData';
import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { closedOpenLinesFrom, type ClosedOpenLine } from './showCloseNotes';
import type { ShowDayReconciliationEntry } from './showDayReconciliationSummary';
import type { ShowIncidentSummary } from './showIncidents';

export interface CloseoutShowSummary {
  id: string;
  status?: string | null;
}

export interface CloseoutTrialSummary {
  id: string;
  status?: string | null;
  /** Names the registry whose duties are still owed. */
  registryId?: string | null | undefined;
}

export interface CloseoutClassSummary {
  id: string;
  /** Names the class's registry through its trial. */
  trialId?: string | undefined;
  status?: string | null;
  entryCount?: number | null;
  scoredCount?: number | null;
}

export interface ResultSubmissionSummary {
  status?: string | null | undefined;
  trial_id?: string | null | undefined;
  organization?: string | null | undefined;
  submitted_at?: string | null | undefined;
  /** Set = the record was undone (MYK9-2432): the results are not in. */
  withdrawn_at?: string | null | undefined;
}

export interface CloseoutReadinessInput {
  classes: CloseoutClassSummary[];
  /** Absent: no registry is named, so none of its duties are listed. */
  trials?: CloseoutTrialSummary[];
  entries: ShowDayReconciliationEntry[];
  /** `null` when the incident log could not be read. */
  incidents: Pick<ShowIncidentSummary, 'reportableCount' | 'urgentCount'> | null;
  /** `null` when result submissions could not be read. */
  submissions: readonly ResultSubmissionSummary[] | null;
  /** What the score history says since the results file went (MYK9-2078). Absent: not checked. */
  scoreChanges?: ScoreChangeRead | undefined;
  /** Unconfirmed pull flags, from `useCloseoutFlaggedPulls` (MYK9-2180). Absent: not listed. */
  flaggedPulls?: WhatIsLeftInput['flaggedPulls'];
  /** Entry forms with payment due, from `useCloseoutPaymentDue` (MYK9-2552). Absent: not listed. */
  paymentDue?: WhatIsLeftInput['paymentDue'];
  /**
   * The Results tab's rows (`useResultsTabData`): the release facts (posted, printed, judge's
   * initials) the Finish list reads, so the close step lists the same lines (MYK9-2810). Absent:
   * those lines are not checked.
   */
  resultsRows?: readonly ResultsClassRow[] | undefined;
  /**
   * The rows' combined read state. Anything but `ready` (absent counts as ready) means the rows
   * are not evidence of anything: the release lines read unknown, never "nothing left".
   */
  resultsState?: ResultsTabReadState | undefined;
}

export interface CloseoutReadiness {
  concerns: string[];
  /** `concerns`, each with the kind it came from, so the close step can link one (MYK9-2145). */
  concernItems: readonly CloseConcern[];
  hasConcerns: boolean;
  /** What the Finish list still shows open or unknown; recorded when the show is closed. */
  openLines: readonly ClosedOpenLine[];
}

export interface CloseoutCascadeTargets {
  showId: string;
  trialIds: string[];
  classIds: string[];
}

export function isShowClosedOut(status: string | null | undefined): boolean {
  return isCompletedStatus(status);
}

export function buildCloseoutReadiness(input: CloseoutReadinessInput): CloseoutReadiness {
  // The concerns are the one calculation's, so this step cannot count a show differently from
  // the screens that count the same classes (MYK9-1945).
  const releaseRead = input.resultsState ?? 'ready';
  const rows = releaseRead === 'ready' ? (input.resultsRows ?? []) : [];
  // The Finish list's rows can be "ready" and still not know a fact: a class with no release
  // record reads `release-unknown`, and with the print history unreadable a printed sheet looks
  // like an unprinted one. Neither is "nothing left" or "left": it is unknown (MYK9-2810).
  const paperworkUnreadable = rows.some(row => !row.paperworkAvailable);
  const releaseUnknownIds = new Set(
    rows.filter(row => row.phase === 'release-unknown').map(row => row.id)
  );
  const rowById = new Map(rows.map(row => [row.id, row] as const));
  const left = calculateWhatIsLeft({
    classes: input.classes.map(cls => {
      const row = rowById.get(cls.id);
      return {
        ...(row && !releaseUnknownIds.has(cls.id)
          ? paperworkUnreadable
            ? { releasedAt: row.releasedAt }
            : {
                releasedAt: row.releasedAt,
                phase: row.phase,
                takesJudgeSignOff: row.takesJudgeSignOff,
                judgeSignedOffAt: row.judgeSignedOffAt,
              }
          : {}),
        id: cls.id,
        trialId: cls.trialId,
        status: cls.status,
        expectedCount: cls.entryCount == null ? null : Number(cls.entryCount),
        scoredCount: cls.scoredCount == null ? null : Number(cls.scoredCount),
      };
    }),
    trials: input.trials ?? [],
    entries: input.entries,
    incidents: input.incidents,
    submissions: input.submissions,
    scoreChanges: input.scoreChanges,
    flaggedPulls: input.flaggedPulls,
    paymentDue: input.paymentDue,
  });
  // Same shape as the flagged-pull and payment lines: a read that has not produced data lists
  // its own "checking" or "could not check" concern and is recorded with no count (MYK9-2810).
  const unknownText =
    releaseRead === 'ready' && !paperworkUnreadable && releaseUnknownIds.size === 0
      ? null
      : releaseRead === 'loading'
        ? RELEASE_LOADING_TEXT
        : RELEASE_FAILED_TEXT;
  const concernItems = unknownText
    ? [...left.concernItems, { kind: 'release-unknown' as const, text: unknownText }]
    : left.concernItems;
  return {
    concerns: unknownText ? [...left.concerns, unknownText] : [...left.concerns],
    concernItems,
    hasConcerns: concernItems.length > 0,
    openLines: [
      ...closedOpenLinesFrom(left.lines),
      ...(unknownText ? [{ key: 'release-unknown', count: null }] : []),
    ],
  };
}

export function selectCloseoutCascadeTargets(input: {
  show: CloseoutShowSummary;
  trials: CloseoutTrialSummary[];
  classes: CloseoutClassSummary[];
}): CloseoutCascadeTargets {
  return {
    showId: input.show.id,
    trialIds: input.trials.filter(trial => needsCascade(trial.status)).map(trial => trial.id),
    classIds: input.classes.filter(cls => needsCascade(cls.status)).map(cls => cls.id),
  };
}
