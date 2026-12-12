/**
 * The one calculation of what is left before a show can close (MYK9-1945, phase 1).
 *
 * Pure on purpose: every screen that counts "what is left" adapts its own data into
 * {@link WhatIsLeftInput} and reads this, so the Results tab's finish row and filter counts, the
 * Visibility settings sheet and the close step cannot count one show three ways.
 *
 * A caller passes only what it has. A class fact left `undefined` is "not tracked by this caller":
 * it never counts toward the line that needs it, and a line that none of the passed classes can
 * answer reports `open: null` (unknown), never "nothing left".
 */
import {
  describeEntryRemovals,
  type EntryRemovalCounts,
} from '@/features/payments/pullReconciliation';
import {
  getCloseoutDuties,
  getTrialRegistry,
  getTrialTimezone,
  lastTrialDay,
  resultsDeadlineCoversTrialType,
  resultsDeadlineFor,
  type RegistryId,
} from '@/features/registries';
import {
  summarizeShowDayReconciliation,
  type ShowDayReconciliationEntry,
} from '@/features/show-workbench/showDayReconciliationSummary';
import type { ShowIncidentSummary } from '@/features/show-workbench/showIncidents';
import type { ResultsClassPhase } from '@/features/results-tab/resultsNextAction';
import { coveredUntil, isWithdrawnSubmission, newestSubmissionAt } from './submissionTimes';
import {
  buildCloseConcerns,
  flaggedPullsLine,
  judgeSignOffConcern,
  pendingReviewLine,
  type CloseConcern,
} from './closeConcerns';
import type { FlaggedPullsRead } from './flaggedPulls';
import { paymentDueLine, type PaymentDueRead } from './paymentDue';
import { countRawEntryManagementPendingBucket } from '@/utils/entryCountSelectors';
import { isCancelledStatus, needsCascade, normalizeCloseoutStatus } from './closeoutStatus';
import { isCancelledClass as isCancelled, readUnreleased } from './unreleasedLine';

const SUBMITTED_STATUSES = new Set(['sent', 'submitted']);

export interface WhatIsLeftClass {
  id: string;
  /** Names the class's registry through its trial. */
  trialId?: string | undefined;
  /** The stored status, in any spelling the schedule carries. */
  status?: string | null | undefined;
  /** Dogs the class expects to run. `null` = the count could not be read. */
  expectedCount: number | null;
  /** Of `expectedCount`, those accounted for. `null` = could not be read. */
  scoredCount: number | null;
  /** `results_released_at`. `undefined` = this caller does not track release. */
  releasedAt?: string | null | undefined;
  /** The Results tab's phase for the class. `undefined` = this caller has no print or sign-off facts. */
  phase?: ResultsClassPhase | undefined;
  /** The class owes the judge's sign-off (Results tab only). */
  takesJudgeSignOff?: boolean | undefined;
  judgeSignedOffAt?: string | null | undefined;
}

export interface WhatIsLeftTrial {
  id?: string | null | undefined;
  registry_id?: string | null;
  registryId?: string | null | undefined;
  /** The trial's day (`trials.date`). Absent = the deadline cannot be worked out. */
  trialDate?: string | null | undefined;
  timezone?: string | null | undefined;
  /** The discipline (`trials.trial_type`); the deadline rules cover scent work only. */
  trialType?: string | null | undefined;
  /** A cancelled trial did not happen, so it never sets the results deadline. */
  status?: string | null | undefined;
}

export interface WhatIsLeftInput {
  classes: readonly WhatIsLeftClass[];
  trials: readonly WhatIsLeftTrial[];
  entries: readonly ShowDayReconciliationEntry[];
  /** `null` when the incident log could not be read. */
  incidents: Pick<ShowIncidentSummary, 'reportableCount' | 'urgentCount'> | null;
  /** `null` when result submissions could not be read. */
  submissions:
    | readonly {
        status?: string | null | undefined;
        organization?: string | null | undefined;
        /** `result_submissions.submitted_at`: when the file went. */
        submitted_at?: string | null | undefined;
        /** Set = the record was undone (MYK9-2432): the results are not in. */
        withdrawn_at?: string | null | undefined;
      }[]
    | null;
  /** What the score history says since the results file went. `undefined` = this caller does not look. */
  scoreChanges?: ScoreChangeRead | undefined;
  /** Dogs sharing one handler in a class (MYK9-2031); `undefined` = not looked: reads unknown. */
  handlerClashes?:
    { count: number; classIds: readonly string[]; entryIds?: readonly string[] } | undefined;
  /**
   * Unconfirmed check-in pull flags, from `useCloseoutFlaggedPulls` (MYK9-2180): the one read the
   * Finish list and the close step share. `undefined` = this caller does not look: no line.
   */
  flaggedPulls?:
    | (Pick<FlaggedPullsRead, 'status'> & { dogCount?: number; deskResolvable?: boolean })
    | undefined;
  /** Entry forms with payment due, from `useCloseoutPaymentDue` (MYK9-2552). `undefined` = no line. */
  paymentDue?: PaymentDueRead | undefined;
}

/**
 * Newest change to a score the results file carries (`entry_score_audit.changed_at`), per class
 * id (MYK9-2078). `loading` and `unreadable` are their own states: neither may read as "no change".
 */
export type ScoreChangeRead =
  | { status: 'loading' }
  | { status: 'unreadable' }
  | { status: 'read'; latestByClass: ReadonlyMap<string, string> };

/** Whether the app-sent results file still matches the scores. */
export type SentFileCheck = 'current' | 'changed' | 'unknown' | 'checking';

export type WhatIsLeftLineKey =
  | 'unknown-counts'
  | 'unscored'
  | 'pending-review'
  | 'handler-clash'
  | 'unreleased'
  | 'to-print'
  | 'judge-sign-off'
  | 'results-submission'
  | 'refund-review'
  | 'payment-due'
  | 'flagged-pulls'
  | 'incidents';

export interface WhatIsLeftLine {
  /** Registry duties carry the registry's own key (`akc-results-file`), so lines never collide. */
  key: string;
  kind: WhatIsLeftLineKey;
  label: string;
  /** Items the line counts; `null` when the line is not a count of items. */
  count: number | null;
  /** The classes the line counted, so a link can open exactly them. */
  classIds: readonly string[];
  /** A handler-clash line only: the entries it counted, so its link lands on exactly those dogs. */
  entryIds?: readonly string[];
  /** `true` = something left, `false` = nothing left, `null` = this caller cannot say. */
  open: boolean | null;
  /**
   * A to-print line only (MYK9-2961): `none-posted` = no class has posted, `unknown` = a release
   * could not be read or a correction is under way. Either way "nothing to print" is not "all printed".
   */
  printStatus?: 'none-posted' | 'unknown';
  registryId?: RegistryId;
  /**
   * A results-submission line only: the `YYYY-MM-DD` the registry wants the results by, counted
   * from the show's last trial day in its own time zone. Absent when the registry has no verified
   * deadline or no trial date was passed.
   */
  deadline?: string;
  /** The sentence the close step shows for the line while it is open or unknown. */
  closeConcern?: string;
  /** An app-sent results file only; absent when nothing was sent or the caller does not look. */
  sentFileCheck?: SentFileCheck;
  /**
   * A flagged-pulls line only: the Check-in desk can resolve at least one of its flags, so the line
   * links there (MYK9-2180). False when every flag is listed on the close-out screen itself.
   */
  deskLink?: boolean;
}

export interface WhatIsLeft {
  unknownCountClassIds: readonly string[];
  unscoredClassIds: readonly string[];
  /** Not cancelled, with a dog to release, and known not released (MYK9-2817). */
  unreleasedClassIds: readonly string[];
  /** Released, paperwork not printed (`phase === 'released'`). */
  toPrintClassIds: readonly string[];
  needsInitialsClassIds: readonly string[];
  doneClassIds: readonly string[];
  /** Per Results phase, over the classes that carried one. */
  phaseCounts: Readonly<Record<ResultsClassPhase, number>>;
  /**
   * The Results finish row's "all done": every class that ran is released and the judge has
   * signed. It does not look at printing; a class's own "Done" does (`doneClassIds`).
   * `false` when no class carried a phase.
   */
  releasedAndInitialed: boolean;
  /** `decisionsUnknown` above zero: saved refund decisions were not read, so `count` is partial. */
  refundReview: { count: number; removals: EntryRemovalCounts; decisionsUnknown: number };
  registryIds: readonly RegistryId[];
  lines: readonly WhatIsLeftLine[];
  /** The close step's sentences, in its order. */
  concerns: readonly string[];
  /** The same sentences, each with the kind it came from, so the close step can link one. */
  concernItems: readonly CloseConcern[];
}

const PHASES: readonly ResultsClassPhase[] = [
  'not-started',
  'in-ring',
  'needs-coin-flip',
  'needs-checking',
  'ready-to-release',
  'release-unknown',
  'released',
  'needs-initials',
  'done',
  'cancelled',
  'no-dogs',
];

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function ids(classes: readonly WhatIsLeftClass[]): string[] {
  return classes.map(cls => cls.id);
}

/** The Results finish row's rule, unchanged: every class that ran is released and initialed. */
function isReleasedAndInitialed(classes: readonly WhatIsLeftClass[]): boolean {
  const withPhase = classes.filter(cls => cls.phase !== undefined);
  // A class that ran, plus any class that owes the judge's sign-off without a dog to release.
  const ran = withPhase.filter(
    cls => (cls.phase !== 'cancelled' && cls.phase !== 'no-dogs') || cls.takesJudgeSignOff === true
  );
  return (
    ran.length > 0 &&
    ran.every(
      cls =>
        (cls.phase === 'released' || cls.phase === 'done') &&
        // Nothing to release when no dog was expected.
        (Boolean(cls.releasedAt) || cls.expectedCount === 0) &&
        (cls.judgeSignedOffAt ?? null) !== null
    )
  );
}

export function calculateWhatIsLeft(input: WhatIsLeftInput): WhatIsLeft {
  const { classes } = input;

  // A class whose counts could not be READ is not a class with nothing outstanding.
  // A cancelled class did not run, whatever its counts say (MYK9-2817): the row's phase says so.
  const unknown = classes.filter(
    cls =>
      (cls.expectedCount == null || cls.scoredCount == null) &&
      needsCascade(cls.status) &&
      !isCancelled(cls)
  );
  const unscored = classes.filter(
    cls =>
      cls.expectedCount != null &&
      cls.scoredCount != null &&
      Number(cls.expectedCount) > 0 &&
      Number(cls.scoredCount) < Number(cls.expectedCount) &&
      needsCascade(cls.status) &&
      !isCancelled(cls)
  );
  // A pending entry is out of the scoring count (#2712) but is not resolved. One rule, Show Desk's
  // (MYK9-2752): counted over the show's entries, not summed per class.
  const waitingReview = countRawEntryManagementPendingBucket(input.entries);
  const { unreleased, line: unreleasedLine } = readUnreleased(classes);
  const phased = classes.filter(cls => cls.phase !== undefined);
  const byPhase = (phase: ResultsClassPhase) => phased.filter(cls => cls.phase === phase);
  const toPrint = byPhase('released');
  const needsInitials = byPhase('needs-initials');
  // MYK9-2961: what Finish may say about printing, read from each class's own release time, never
  // inferred from the workflow phase. `posted` = released and past any correction; `uncertain` =
  // the release could not be read, or a correction is under way, so nothing may be claimed.
  const live = phased.filter(cls => cls.phase !== 'cancelled' && cls.phase !== 'no-dogs');
  // A class counts as posted only when it holds a release time AND sits in a phase that follows
  // release. A reopened class keeps its release time but is back in the ring: uncertain.
  const POSTED_PHASES: readonly ResultsClassPhase[] = ['released', 'needs-initials', 'done'];
  const isPosted = (cls: WhatIsLeftClass) =>
    Boolean(cls.releasedAt) && POSTED_PHASES.includes(cls.phase as ResultsClassPhase);
  const isUncertain = (cls: WhatIsLeftClass) =>
    cls.releasedAt === undefined ||
    cls.phase === 'release-unknown' ||
    (Boolean(cls.releasedAt) && !isPosted(cls)) ||
    cls.phase === 'needs-checking' ||
    cls.phase === 'needs-coin-flip';
  const uncertainCount = live.filter(isUncertain).length;
  const postedCount = live.filter(cls => !isUncertain(cls) && isPosted(cls)).length;
  const printStatus: 'none-posted' | 'unknown' | undefined =
    toPrint.length > 0
      ? undefined
      : uncertainCount > 0
        ? 'unknown'
        : postedCount === 0
          ? 'none-posted'
          : undefined;
  const phaseCounts = Object.fromEntries(
    PHASES.map(phase => [phase, byPhase(phase).length])
  ) as Record<ResultsClassPhase, number>;

  // Only the pull/refund figures matter to close-out, and they do not depend on when an entry
  // was taken, so no desk window is needed here.
  const reconciliation = summarizeShowDayReconciliation([...input.entries], null);
  const submittedRows = input.submissions?.filter(
    row =>
      !isWithdrawnSubmission(row) && SUBMITTED_STATUSES.has(normalizeCloseoutStatus(row.status))
  );
  const hasSubmittedResults = submittedRows?.some(() => true);
  // A submission names the registry it went to; one that names none (an older row) covers every
  // registry rather than leaving a line open that was in fact sent.
  const registrySubmitted = (registryId: RegistryId): boolean =>
    submittedRows?.some(
      row => !row.organization || row.organization.toUpperCase() === registryId
    ) ?? false;

  const registryByTrial = new Map<string, RegistryId>();
  const registryIds: RegistryId[] = [];
  for (const trial of input.trials) {
    const registryId = getTrialRegistry(trial).id;
    if (trial.id) registryByTrial.set(trial.id, registryId);
    if (!registryIds.includes(registryId)) registryIds.push(registryId);
  }

  const lines: WhatIsLeftLine[] = [];
  const unreadable = (n: number) => `${plural(n, 'class has', 'classes have')}`;
  lines.push({
    key: 'unknown-counts',
    kind: 'unknown-counts',
    label: 'Classes whose entries could not be read',
    count: unknown.length,
    classIds: ids(unknown),
    open: unknown.length > 0,
    closeConcern: `${unreadable(unknown.length)} entry data we could not load, so scoring completeness is unknown.`,
  });
  lines.push({
    key: 'unscored',
    kind: 'unscored',
    label: `${plural(unscored.length, 'class', 'classes')} with unscored entries`,
    count: unscored.length,
    classIds: ids(unscored),
    open: unscored.length > 0,
    closeConcern: `${plural(unscored.length, 'class still has', 'classes still have')} unscored entries.`,
  });
  lines.push(pendingReviewLine(waitingReview));
  // MYK9-2031: the marked catalog names the handler when it differs from the owner (AKC Scent Work
  // regulations ch. 3 sec. 36). MYK9-2733: one handler may really run two dogs, so this is
  // information to check, never work left: `open` is false and there is no `closeConcern`.
  const clashes = input.handlerClashes;
  lines.push({
    key: 'handler-clash',
    kind: 'handler-clash',
    label: clashes
      ? `${plural(clashes.count, 'dog shares', 'dogs share')} a handler with another dog in their class. Check the run order and the marked catalog's handler names.`
      : 'Handlers to check',
    count: clashes?.count ?? null,
    classIds: clashes?.classIds ?? [],
    ...(clashes?.entryIds ? { entryIds: clashes.entryIds } : {}),
    open: clashes ? false : null,
  });
  lines.push(unreleasedLine);
  lines.push({
    key: 'to-print',
    kind: 'to-print',
    label: `${plural(toPrint.length, 'class', 'classes')} with results to print`,
    count: toPrint.length,
    classIds: ids(toPrint),
    open: phased.length > 0 ? toPrint.length > 0 : null,
    // MYK9-2961: no class has posted yet, so there is nothing to print and nothing printed.
    ...(printStatus ? { printStatus } : {}),
    ...(toPrint.length > 0
      ? { closeConcern: `${plural(toPrint.length, 'class has', 'classes have')} results to print.` }
      : {}),
  });

  for (const registryId of registryIds) {
    // A class that names no trial belongs to a registry only when the show has just the one.
    const classesOfRegistry = needsInitials.filter(cls =>
      cls.trialId === undefined
        ? registryIds.length === 1
        : registryByTrial.get(cls.trialId) === registryId
    );
    for (const duty of getCloseoutDuties(registryId)) {
      if (duty.kind === 'judge-sign-off') {
        lines.push({
          key: duty.key,
          kind: 'judge-sign-off',
          label: duty.label,
          count: classesOfRegistry.length,
          classIds: ids(classesOfRegistry),
          open: phased.length > 0 ? classesOfRegistry.length > 0 : null,
          registryId,
          ...(classesOfRegistry.length > 0
            ? { closeConcern: judgeSignOffConcern(registryId, classesOfRegistry.length) }
            : {}),
        });
      } else {
        const sentAt =
          duty.recordedBy === 'app'
            ? newestSubmissionAt(input.submissions, registryId, 'sent')
            : null;
        const read = input.scoreChanges;
        let sentFileCheck: SentFileCheck | undefined;
        if (sentAt !== null && read !== undefined) {
          const coveredAt = coveredUntil(input.submissions, registryId) ?? sentAt;
          if (read.status !== 'read')
            sentFileCheck = read.status === 'loading' ? 'checking' : 'unknown';
          else {
            sentFileCheck = 'current';
            for (const cls of classes) {
              const belongs =
                cls.trialId === undefined
                  ? registryIds.length === 1
                  : registryByTrial.get(cls.trialId) === registryId;
              const changedAt = read.latestByClass.get(cls.id);
              if (belongs && changedAt && Date.parse(changedAt) > coveredAt)
                sentFileCheck = 'changed';
            }
          }
        }
        const deadline = duty.deadline
          ? resultsDeadlineFor(
              registryId,
              lastTrialDay(
                input.trials
                  .filter(
                    trial =>
                      getTrialRegistry(trial).id === registryId &&
                      !isCancelledStatus(trial.status) &&
                      resultsDeadlineCoversTrialType(trial.trialType)
                  )
                  .map(trial => ({ date: trial.trialDate, timeZone: getTrialTimezone(trial) }))
              )
            )
          : null;
        lines.push({
          key: duty.key,
          kind: 'results-submission',
          ...(deadline === null ? {} : { deadline }),
          ...(sentFileCheck === undefined ? {} : { sentFileCheck }),
          label: duty.label,
          count: null,
          classIds: [],
          // Unread is its own state: offline, it may not claim "nothing submitted".
          open: input.submissions === null ? null : !registrySubmitted(registryId),
          registryId,
        });
      }
    }
  }

  const refundCount = reconciliation.refundReviewCount;
  // MYK9-2099: a removal whose saved decision was not read may already be denied. Unknown is its
  // own state: the line claims neither a count nor "nothing left".
  const refundDecisionsUnknown = reconciliation.refundDecisionUnknownCount > 0;
  lines.push({
    key: 'refund-review',
    kind: 'refund-review',
    label: refundDecisionsUnknown
      ? 'Refunds to decide: saved refund decisions could not be loaded'
      : `${plural(refundCount, 'refund', 'refunds')} to decide`,
    count: refundDecisionsUnknown ? null : refundCount,
    classIds: [],
    open: refundDecisionsUnknown ? null : refundCount > 0,
    closeConcern: refundDecisionsUnknown
      ? 'Saved refund decisions could not be loaded, so the refunds still to decide are unknown.'
      : `${refundCount} paid ${refundCount === 1 ? 'entry' : 'entries'} (${describeEntryRemovals(reconciliation.refundReviewRemovals)}) ${refundCount === 1 ? 'needs' : 'need'} refund review.`,
  });
  const paymentLine = paymentDueLine(input.paymentDue);
  if (paymentLine) lines.push(paymentLine);
  // MYK9-2145 / MYK9-2180: unconfirmed check-in pull flags, from the caller's shared read.
  const flaggedLine = flaggedPullsLine(input.flaggedPulls);
  if (flaggedLine) lines.push(flaggedLine);
  const incidentCount = input.incidents?.reportableCount ?? 0;
  lines.push({
    key: 'incidents',
    kind: 'incidents',
    label: `${plural(incidentCount, 'reportable incident', 'reportable incidents')} in the log`,
    count: input.incidents === null ? null : incidentCount,
    classIds: [],
    open: input.incidents === null ? null : incidentCount > 0,
    closeConcern:
      input.incidents === null
        ? 'The incident log could not be checked, so open reportable incidents are unknown.'
        : `${incidentCount} reportable ${incidentCount === 1 ? 'incident is' : 'incidents are'} still in the incident log.`,
  });

  const concernItems = buildCloseConcerns({
    lines,
    submissionsUnread: input.submissions === null,
    hasSubmittedResults: Boolean(hasSubmittedResults),
  });

  return {
    unknownCountClassIds: ids(unknown),
    unscoredClassIds: ids(unscored),
    unreleasedClassIds: ids(unreleased),
    toPrintClassIds: ids(toPrint),
    needsInitialsClassIds: ids(needsInitials),
    doneClassIds: ids(byPhase('done')),
    phaseCounts,
    releasedAndInitialed: isReleasedAndInitialed(classes),
    refundReview: {
      count: refundCount,
      removals: reconciliation.refundReviewRemovals,
      decisionsUnknown: reconciliation.refundDecisionUnknownCount,
    },
    registryIds,
    lines,
    concerns: concernItems.map(item => item.text),
    concernItems,
  };
}
