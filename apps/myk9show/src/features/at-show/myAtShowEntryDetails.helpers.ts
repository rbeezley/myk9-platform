/**
 * Pure derivation for the exhibitor "Your dogs today" show-day view.
 *
 * Sourced entirely from already-replicated rows (offline-first show-day
 * constraint — see `openspec/changes/exhibitor-elderly-ux-remediation`):
 * `ReplicatedEntry` for per-entry dog/armband/check-in state, and the class
 * summary (`class_name`/`class_status`) already fetched by
 * `useAtShowClassList` for the class-picker view. No direct Supabase reads.
 *
 * @module at-show/myAtShowEntryDetails.helpers
 */
import { formatRingLabel } from '@/utils/ringLabel';
import type { CheckInStatus } from '@myk9/core';
import {
  isAwaitingApproval,
  isNotYetInClass,
  isExpectedEntry,
  isNonRunningEntry,
  isPulledEntry,
} from '@/features/_shared/entryAccounting';
import { isFinishedEntry } from '../../../../../supabase/functions/_shared/runOrder';
import type { ReplicatedEntry } from '@/services/replication';
import { UserRole } from '@/types/auth-types';
import { isTrialDayToday } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import { getTrialTimezone } from '@/features/registries';
import { parseShowDate } from '@/pages/MyEntriesPage/modules/myEntriesStats.helpers';
import type { SelfCheckinState } from '@/hooks/queries/useSelfCheckinEnabled';
import type { ClassEntry } from '@myk9/ringside';
import { formatAtShowClassTime } from './atShowClassTiming';
import type { RunQueueState } from '@myk9/ringside/run-queue';
import { withServerPlace } from '@/utils/showEntryRunQueue';
import type { QueuePlace } from '@/hooks/queries/useMyEntryQueuePlaces';
import { formatOwnResultLine } from '@/features/result-card/ownResultLine';

const STAFF_ROLES: readonly UserRole[] = [
  UserRole.SITE_ADMIN,
  UserRole.SECRETARY,
  UserRole.JUDGE,
  UserRole.CLUB_ADMIN,
  UserRole.CHAIRMAN,
  UserRole.STEWARD,
];

/**
 * True when an account is exhibitor-only for show-day purposes — has the
 * exhibitor role and none of the staff roles that use ringside class
 * administration. Staff accounts (including a secretary who also exhibits)
 * keep the class-first default; see the design's "Exhibitor show day starts
 * from owned entries, not ringside class administration" decision.
 */
export function isExhibitorOnlyForAtShow(hasRole: (role: UserRole) => boolean): boolean {
  return hasRole(UserRole.EXHIBITOR) && !STAFF_ROLES.some(role => hasRole(role));
}

export interface AtShowClassSummary {
  className: string;
  classStatus: string;
  /**
   * MYK9-1847: the class's stored status is `cancelled`. Its own fact, carried from the class
   * list's `is_cancelled`: `classStatus` here is the ringside-mapped value, where cancelled
   * reads as `no-status`, so it can never answer this question.
   */
  isCancelled?: boolean | undefined;
  resultsReleasedAt?: string | null | undefined;
  expectedStartLabel?: string | undefined;
  /** "Ring 2" / "Gym" once the secretary posts the class's ring (MYK9-3294). */
  ringLabel?: string | undefined;
  /** The class's raw `start_time` (ISO instant or clock string), for ordering only. */
  startTime?: string | undefined;
  /** The class's `class_order`, the secretary's own sequence, for ordering ties. */
  classOrder?: number | undefined;
  isRevisedStart?: boolean | undefined;
  /** MYK9-1970: `classes.scores_on_paper` from the class row this device holds; absent follows the show. */
  scoresOnPaper?: boolean | undefined;
  /**
   * The class/trial/show self-check-in cascade already resolved by the
   * caller (`useSelfCheckinStateMap`). Missing/undefined is treated as
   * 'unknown' — a class the map hasn't answered for yet (still loading, or
   * the read failed, including offline) must never expose Check In as if it
   * were known-allowed (MYK9-800 follow-up).
   */
  selfCheckinState?: SelfCheckinState | undefined;
}

function ringLabelOf(cls: ClassEntry): { ringLabel?: string } {
  const label = formatRingLabel(cls.ring ?? null);
  return label ? { ringLabel: label } : {};
}

/** One class-list row as the "Your dogs today" rows read it. */
export function toAtShowClassSummary(
  cls: ClassEntry,
  timeZone: string,
  selfCheckinState: SelfCheckinState
): AtShowClassSummary {
  return {
    className: cls.class_name,
    classStatus: cls.class_status,
    // MYK9-1847: the raw cancelled fact; class_status is ringside-mapped (cancelled reads no-status).
    ...(cls.is_cancelled === true ? { isCancelled: true } : {}),
    ...(cls.start_time
      ? { expectedStartLabel: formatAtShowClassTime(cls.start_time, timeZone) }
      : {}),
    ...(cls.start_time ? { startTime: cls.start_time } : {}),
    ...ringLabelOf(cls),
    classOrder: cls.class_order,
    isRevisedStart: Boolean(cls.revised_expected_start),
    ...(cls.scores_on_paper != null ? { scoresOnPaper: cls.scores_on_paper } : {}),
    resultsReleasedAt: cls.results_released_at ?? null,
    selfCheckinState,
  };
}

/** One own entry's result as the exhibitor's masked read returned it (MYK9-1026). */
export interface OwnShowResult {
  isScored: boolean;
  resultStatus: string | null;
  searchTimeSeconds: number | null;
  totalFaults: number | null;
  /** Null until the class is released; the masked read withholds it before. */
  finalPlacement: number | null;
  resultsReleasedAt: string | null;
  /** `classes.judge_signed_off_at`: the result reads preliminary until it is set (MYK9-2709). */
  judgeSignedOffAt?: string | null | undefined;
  /** Dogs that ran in the class (`classes.scored_count`): the "of N" of a placement. */
  classScoredCount?: number | null | undefined;
  /**
   * True only when the server's masked view answered. The offline fallback nulls the
   * same result columns, so a null status from it says nothing about release (MYK9-1519).
   */
  serverConfirmed?: boolean | undefined;
  /** Who the server counts toward "everyone on the entry" (MYK9-2311); undefined when not read. */
  handlerId?: string | null | undefined;
  dogOwnerId?: string | null | undefined;
  dogCoOwnerId?: string | null | undefined;
}

export const NO_OWN_RESULTS: ReadonlyMap<string, OwnShowResult> = new Map();

export interface AtShowEntryDetail {
  entryId: string;
  classId: string | null;
  dogName: string;
  armband: string | null;
  checkInStatus: CheckInStatus;
  /** Null when the class isn't in today's replicated class list yet. */
  className: string | null;
  expectedStartLabel: string | null;
  /** The class's posted ring ("Ring 2"), or null until posted (MYK9-3294). */
  ringLabel?: string | null | undefined;
  isRevisedStart: boolean;
  /** Whether the exhibitor's row has a run-order position assigned. */
  hasRunOrder: boolean;
  isScored: boolean;
  /**
   * Done without a score by a recorded result (absent, excused, disqualified): out of
   * the running line, so no place, waiting line or check-in (MYK9-2788). Read from the server's
   * finished flag on the replica row (MYK9-2786), which never names the outcome; the result
   * itself still shows only from the masked own read.
   */
  isSettled?: boolean | undefined;
  /** MYK9-3068: the entry lifecycle says the dog will not run (moved, rejected, absent, scratched); the one accounting predicate. */
  notRunning?: boolean | undefined;
  /** Not yet approved (Pending): the dog is outside the line, so no place or waiting line (MYK9-2391). */
  awaitingApproval?: boolean | undefined;
  /** The exhibitor's own masked result (MYK9-1026). Null when withheld or not scored. */
  resultStatus: string | null;
  resultTimeSeconds: number | null;
  /** Fault count; the row shows it on a Q above zero (the #2879 rule). Null when withheld. */
  resultFaults: number | null;
  /** The one-sentence result, "Qualified, 0:52.40, 2nd of 14" (`formatOwnResultLine`). Null when withheld. */
  resultLine?: string | null | undefined;
  /** True while the class is unreleased: the row labels the result "preliminary". */
  isPreliminary: boolean;
  /** The own placement, only once the class is released (MYK9-1944); null otherwise. */
  releasedPlacement?: number | null | undefined;
  /** Scored, but the release preset withholds the result: the row says it is not released (MYK9-1519). */
  isResultWithheld?: boolean | undefined;
  /** The entry's people by id, for the results-public note (MYK9-2311). */
  handlerId?: string | null | undefined;
  dogOwnerId?: string | null | undefined;
  dogCoOwnerId?: string | null | undefined;
  /** The class's resolved self-check-in cascade (MYK9-800 follow-up). */
  selfCheckinState: SelfCheckinState;
  /** "<trial label> · <date>" (`formatAtShowTrialHeading`), or null before the trial replica resolves. */
  trialLabel: string | null;
  /** The class's status, so a notice can tell a running class from a waiting one. */
  classStatus?: string | undefined;
  /** MYK9-1847: the class is cancelled (see `AtShowClassSummary.isCancelled`). */
  isCancelled?: boolean | undefined;
  /** MYK9-1970: the class is judged on paper, so the place in line is a position only. */
  scoresOnPaper?: boolean | undefined;
  /** The class's `class_order`; breaks ties between classes with equal or unknown starts. */
  classOrder?: number | undefined;
  /** The dog's id, so two dogs sharing a call name stay two dogs. Falls back to the name. */
  dogKey?: string | undefined;
  /** The stored run order, for the run-queue tie-break (never displayed). */
  runOrder?: number | null | undefined;
  /** The class's raw start time, parsed for ordering by `orderMyEntriesToday`. */
  startTime?: string | null | undefined;
  /** The trial's IANA zone, for reading a start instant and a freshness time on its clock. */
  trialTimezone?: string | null | undefined;
}

export type AtShowEntryNextAction =
  | { kind: 'check-in' }
  | { kind: 'wait-running-order' }
  | { kind: 'view-class' }
  | { kind: 'scored' }
  | { kind: 'self-checkin-disabled' }
  | { kind: 'self-checkin-unknown' };

/** A trial's own calendar day + timezone, keyed by trial id (from `useAtShowClassList`'s groups). */
export interface AtShowTrialSummary {
  date: string;
  timezone: string;
  /** `formatAtShowTrialHeading`'s output for this trial — the same "<trial label> · <date>" string the class-picker's trial section headers already render (MYK9-704: reuse the existing label, never a fresh concatenation). */
  label?: string | undefined;
}

/**
 * Build the exhibitor's "today" entry list for one show from the entries the
 * account owns (already resolved by `useMyAtShowEntries`) plus the class
 * summaries the class-picker view already has in memory.
 *
 * A multi-day show has one trial per day, and an exhibitor's entries span
 * every day of the show — so this filters to the entries whose OWN trial's
 * calendar day is today, in that trial's timezone (never the device's or
 * UTC's), reusing the same rule My Shows' day check-in gate uses
 * (`isTrialDayToday`). When a trial can't be resolved yet (`trialsById` has
 * no row — the class/trial replica hasn't hydrated), the entry is kept: it's
 * indistinguishable from every other day and dropping it would hide a valid
 * entry rather than a wrong one, and `hasRunOrder`/`className` still gate
 * check-in normally in that case (MYK9-800).
 */
/**
 * Done without a score (MYK9-2786, MYK9-2788, MYK9-2826), by the one finished test on this replica
 * row alone. The replica's resolved finished flag (settled before results are masked) covers a
 * withheld result and a released one; the exhibitor's own read is never a second source, because
 * neither source carries a freshness marker and either order of arrival could flip the verdict.
 * The outcome shown on the row still comes from the own read alone (see the INTENT in the builder).
 */
function isSettledEntry(entry: ReplicatedEntry): boolean {
  return isFinishedEntry({
    isFinished: entry.isFinished ?? entry.is_finished,
    resultStatus: entry.resultStatus ?? entry.result_status,
  });
}

export function buildMyAtShowEntryDetails(
  entries: ReplicatedEntry[],
  ownEntryIds: ReadonlySet<string>,
  classesById: ReadonlyMap<string, AtShowClassSummary>,
  trialsById: ReadonlyMap<string, AtShowTrialSummary>,
  resultsByEntryId: ReadonlyMap<string, OwnShowResult> = NO_OWN_RESULTS,
  now: Date = new Date()
): AtShowEntryDetail[] {
  const details: AtShowEntryDetail[] = [];

  for (const entry of entries) {
    if (!ownEntryIds.has(entry.id)) continue;

    const trialId = entry.trialId ?? entry.trial_id;
    const trial = trialId ? (trialsById.get(trialId) ?? null) : null;
    if (trial && !isTrialDayToday(parseShowDate(trial.date), getTrialTimezone(trial), now))
      continue;

    const classSummary = entry.classId ? (classesById.get(entry.classId) ?? null) : null;
    // INTENT: the result comes ONLY from the exhibitor's own masked read
    // (`getUserEntries`), never from this show replica. Sign-out does not wipe
    // the replica, so a staff session on the same device can leave unmasked
    // scores here that a preset or privacy setting withholds from exhibitors.
    // An unreleased result is shown labelled preliminary, as My Entries, the
    // dog page and the show page do (owner decision, MYK9-1026).
    const own = resultsByEntryId.get(entry.id);
    const status = own?.resultStatus ?? null;
    // A pull outranks a result recorded before it (MYK9-1258).
    const pulled = isPulledEntry(entry);
    const hasVisibleResult =
      !pulled && own?.isScored === true && status != null && status !== 'pending';
    // The masked read passes `is_scored` through but nulls the qualification
    // when the preset withholds it, so scored-with-no-status is "withheld" —
    // but only when the server said so, not the offline fallback.
    const isResultWithheld =
      !pulled && own?.serverConfirmed === true && own.isScored === true && status == null;
    const seconds = own?.searchTimeSeconds;
    // The own read is authoritative: a stale class replica must never turn
    // an unreleased result final. A placement is claimed only once released.
    const line = hasVisibleResult
      ? formatOwnResultLine({
          resultStatus: status,
          searchTimeSeconds: seconds,
          finalPlacement: own?.finalPlacement ?? null,
          resultsReleasedAt: own?.resultsReleasedAt ?? null,
          judgeSignedOffAt: own?.judgeSignedOffAt ?? null,
          ranCount: own?.classScoredCount ?? null,
        })
      : null;
    const isPreliminary = line?.isPreliminary ?? false;

    details.push({
      entryId: entry.id,
      classId: entry.classId ?? null,
      dogName: entry.dogCallName ?? 'Your dog',
      armband: entry.armband ?? null,
      checkInStatus: entry.checkInStatus ?? 'no-status',
      className: classSummary?.className ?? null,
      expectedStartLabel: classSummary?.expectedStartLabel ?? null,
      ringLabel: classSummary?.ringLabel ?? null,
      isRevisedStart: classSummary?.isRevisedStart ?? false,
      hasRunOrder: entry.runOrder != null,
      isScored: (entry.isScored ?? false) && !pulled,
      // The server's flag, never this replica's result_status as a verdict: a staff session on
      // this device can leave unmasked results here (see the INTENT above). A row that carries a
      // result (a reset reads 'pending') does not take the flag at all.
      ...(!pulled && !entry.isScored && isSettledEntry(entry) ? { isSettled: true } : {}),
      ...(isAwaitingApproval(entry) ? { awaitingApproval: true } : {}),
      // An unpaid offer (MYK9-3733) still reads as awaiting approval to its exhibitor.
      ...((!isExpectedEntry(entry) && !isNotYetInClass(entry)) || isNonRunningEntry(entry)
        ? { notRunning: true }
        : {}),
      resultStatus: hasVisibleResult ? status : null,
      resultTimeSeconds:
        hasVisibleResult && typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
          ? seconds
          : null,
      resultFaults: hasVisibleResult ? (own?.totalFaults ?? null) : null,
      resultLine: line?.text ?? null,
      isPreliminary,
      // Placement shows from posting; "preliminary" lasts until initials (MYK9-2709).
      releasedPlacement:
        hasVisibleResult && !!own?.resultsReleasedAt && (own?.finalPlacement ?? 0) > 0
          ? (own?.finalPlacement ?? null)
          : null,
      isResultWithheld,
      handlerId: own?.handlerId,
      dogOwnerId: own?.dogOwnerId,
      dogCoOwnerId: own?.dogCoOwnerId,
      selfCheckinState: classSummary?.selfCheckinState ?? 'unknown',
      trialLabel: trial?.label ?? null,
      dogKey: entry.dogId ?? entry.dogCallName ?? entry.id,
      runOrder: entry.runOrder ?? null,
      startTime: classSummary?.startTime ?? null,
      classStatus: classSummary?.classStatus,
      isCancelled: classSummary?.isCancelled === true,
      scoresOnPaper: classSummary?.scoresOnPaper === true,
      classOrder: classSummary?.classOrder,
      trialTimezone: trial ? getTrialTimezone(trial) : null,
    });
  }

  return details;
}

/**
 * The single primary next action for an entry row. Precedence: already
 * scored (nothing to do) > checked in already (nothing to do) > running
 * order not posted yet (don't invite a check-in tap that has nowhere to go)
 * > self-check-in not resolved as allowed for this class (don't offer a tap
 * the `self_checkin_entry` RPC will refuse — MYK9-800 follow-up; this
 * includes 'unknown', since an unresolved cascade is exactly as unsafe to
 * act on as a known-off one) > check in.
 */
export function deriveAtShowNextAction(detail: AtShowEntryDetail): AtShowEntryNextAction {
  if (detail.isScored) return { kind: 'scored' };
  // Done by a recorded result (MYK9-2788): nothing to check in for; the class page says why.
  if (detail.isSettled === true) return { kind: 'view-class' };
  // MYK9-1847: a cancelled class takes no check-in; the row says Cancelled and links the class.
  if (detail.isCancelled === true) return { kind: 'view-class' };
  if (detail.checkInStatus !== 'no-status') return { kind: 'view-class' };
  if (!detail.classId || !detail.className || !detail.hasRunOrder) {
    return { kind: 'wait-running-order' };
  }
  if (detail.selfCheckinState === 'unknown') {
    return { kind: 'self-checkin-unknown' };
  }
  if (detail.selfCheckinState === 'not-allowed') {
    return { kind: 'self-checkin-disabled' };
  }
  return { kind: 'check-in' };
}

/** Check-in states that already say where a dog is; a place in line adds nothing (MYK9-992). */
const NO_PLACE_STATUSES: ReadonlySet<CheckInStatus> = new Set([
  'no-status',
  'in-ring',
  'pulled',
  'completed',
]);

/**
 * True when this dog is waiting to run and its place in line is a fair thing
 * to ask the server for: checked in (or at the gate), not yet scored, with an
 * order posted. Finished, in-ring and pulled dogs are state-only.
 */
export function isAwaitingPlaceInLine(detail: AtShowEntryDetail): boolean {
  return (
    !detail.isScored &&
    detail.isSettled !== true &&
    detail.awaitingApproval !== true &&
    !NO_PLACE_STATUSES.has(detail.checkInStatus) &&
    detail.hasRunOrder
  );
}

/**
 * What a checked-in, unscored dog says about its place in line (MYK9-992):
 * the server's count when known (`places`, from `useMyEntryQueuePlaces`),
 * "Waiting" when an order is posted but the count is unavailable (offline,
 * loading), and 'pending' when no running order is posted. Null for every
 * dog whose state is already shown elsewhere on the row.
 */
export function deriveAtShowQueueLine(
  detail: AtShowEntryDetail,
  place: QueuePlace | undefined
): RunQueueState | { kind: 'pending' } | null {
  if (detail.isScored) return null;
  // MYK9-2788: done by a recorded result (a Withdrawn, say), so out of line.
  if (detail.isSettled === true) return null;
  // MYK9-2391: a Pending dog is outside the line; saying "waiting" or "paper" would claim a place.
  if (detail.awaitingApproval === true) return null;
  // MYK9-1970 (owner, 2026-11-25): a paper class says so before check-in too. Its position is
  // the running order, so it needs a posted order; the place itself only follows check-in.
  if (
    detail.checkInStatus === 'no-status' &&
    detail.scoresOnPaper &&
    detail.hasRunOrder &&
    detail.isCancelled !== true
  ) {
    return { kind: 'paper' };
  }
  if (NO_PLACE_STATUSES.has(detail.checkInStatus)) return null;
  // MYK9-1847: a cancelled class never runs, so there is no place in line to wait for.
  if (detail.isCancelled === true) return null;
  if (!detail.hasRunOrder) return { kind: 'pending' };
  return withServerPlace(
    detail.scoresOnPaper ? { kind: 'paper' } : { kind: 'waiting-unknown' },
    place
  );
}
