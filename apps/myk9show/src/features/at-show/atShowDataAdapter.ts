import { rememberOpenedShow } from '@/services/replication/attendedShowsFilter';
import { isUnresolvedTie } from '@myk9/core';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
/**
 * Phase 1a data-dependency adapter — myK9Show replication → ringside.
 *
 * Implements ringside's `EntryListDataDependencies` (fetchSingleClass /
 * fetchCombinedClasses / forceSyncEntriesAndClasses / subscribeToReplication
 * Changes) on top of myK9Show's existing offline-first replication tables.
 * Modeled on myK9Q's `useEntryListDataHelpers` (pattern, not copy — different
 * table APIs and schema).
 *
 * Post id-migration (#424): ringside `Entry.id`/`classId`/`actualClassId` and
 * `ClassInfo.trialId`/`actualClassId` are now `string` (UUID-native), so
 * myK9Show's string UUIDs pass straight through — NO parseInt. Only `armband`
 * and `placement` are genuine `number` targets; a suffixed armband (`12A`) has
 * no number and travels as `armbandLabel` (MYK9-2800).
 *
 * Field mapping is the VERIFIED data-transform spec in
 * docs/plans/phase-1-execution-package.md (Tables 1 & 2), citing both schemas.
 */

import type { Entry, ClassInfo, EntryListData, EntryListDataDependencies } from '@myk9/ringside';
import { buildCombinedClassName } from '@myk9/ringside/run-queue';
import {
  replicatedArmbandsTable,
  replicatedEntriesTable,
  replicatedClassesTable,
  replicatedTrialsTable,
} from '@/services/replication';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { ReplicatedTrial } from '@/services/replication/ReplicatedTrialsTable';
import {
  composeClassTitle,
  resolveClassSection,
} from '@/services/entryDisplay/entryDisplaySelectors';
import { buildShowArmbandMaps, resolveEntryArmband } from '@/features/_shared/entryArmband';
import type { ShowChangeSignal } from '@/features/show-live-sync/showChangeSignal';
import { getTrialRegistry, getTrialTimezone } from '@/features/registries';
import { subscribeDeviceFinish, withDeviceFinish } from './deviceFinishedClass';
import { buildRingsideStatusInfo, withCombinedStatusLabel } from './ringsideStatusInfo';
import { scoresheetKeyForClass } from '@/pages/scoring/types';
import { settleRingRestores } from '@/utils/checkInTransitions';
import type { AtShowSyncInFlight } from './atShowSyncOutcome';
import { startAtShowSyncRun } from './atShowSyncRun';
import { ringsideEntryRingState } from './atShowEntryRingState';
import { resolveMovedDestinationNames } from './atShowMovedDestination';
import { timeLimitString } from './atShowTimeLimit';
import { classAreaTimeSeconds } from '@/pages/scoring/classScoringRules';
import {
  classifyEntries,
  isNotYetInClass,
  countEntryAccounting,
  type EntryAccountingFields,
} from '@/features/_shared/entryAccounting';

const atShowSyncsInFlight = new Map<string, AtShowSyncInFlight>();

const syncSettledListeners = new Map<string, Set<() => void>>();

/**
 * Run `listener` each time a `syncAtShowData` operation for `showId` settles,
 * after every scope's rows are written, and on failure too: a partial sync
 * still changed local rows. This sync never advances the replication
 * provider's `lastSyncAt`, so the offline readiness badge needs this to notice
 * the page's own hydration (MYK9-766). Returns the unsubscribe.
 */
export function subscribeAtShowSyncSettled(showId: string, listener: () => void): () => void {
  const listeners = syncSettledListeners.get(showId) ?? new Set<() => void>();
  listeners.add(listener);
  syncSettledListeners.set(showId, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && syncSettledListeners.get(showId) === listeners) {
      syncSettledListeners.delete(showId);
    }
  };
}

/**
 * Sync the show's trials, their classes and its entries. Concurrent callers
 * share one operation. `forceFullSync` re-fetches every row instead of the
 * changes since the watermark (offline readiness prime, MYK9-752); it never
 * answers with an incremental operation already running, but waits that one
 * out and runs its own, which later callers then share. Resolves an
 * `AtShowSyncOutcome` (see atShowSyncOutcome.ts), the same one for every caller.
 */
/**
 * A run still unsettled by now is hung (wifi that connects but carries no
 * traffic, MYK9-2924); it fails, so Try again starts fresh, not re-joins it.
 */
export const AT_SHOW_SYNC_DEADLINE_MS = 60_000;

export function syncAtShowData(
  showId: string,
  options?: { forceFullSync?: boolean; skipArmbands?: boolean }
) {
  const running = atShowSyncsInFlight.get(showId);
  const forceFullSync = options?.forceFullSync === true;
  const skipArmbands = options?.skipArmbands === true;
  // Anything shares a forced run; only an ordinary call shares an ordinary one. A run that left
  // the armbands out is never joined by a caller that needs them (MYK9-3206).
  if (running && (running.forced || !forceFullSync) && (!running.skipsArmbands || skipArmbands))
    return running.operation;
  const existing = running?.operation;
  const run = startAtShowSyncRun(showId, forceFullSync, existing, skipArmbands);
  const { operation } = run;
  atShowSyncsInFlight.set(showId, {
    operation,
    forced: forceFullSync,
    skipsArmbands: skipArmbands,
  });
  // MYK9-1629: going offline aborts this run, like the replication pass. The
  // run leaves the map at once, so Try again starts fresh instead of joining it.
  const onOffline = () => run.abort();
  window.addEventListener('offline', onOffline);
  // Not an abort-worded error: callers must see a failed sync, not a cancellation.
  // MYK9-2933: the budget is for this run's own download, so a run queued behind another one
  // starts its timer when the one ahead settles, not while it waits.
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  const startDeadline = () => {
    if (finished) return;
    deadline = setTimeout(
      () => run.abort(new Error('The show data download timed out.')),
      AT_SHOW_SYNC_DEADLINE_MS
    );
  };
  if (existing) void existing.then(startDeadline, startDeadline);
  else startDeadline();
  const forget = () => {
    finished = true;
    clearTimeout(deadline);
    window.removeEventListener('offline', onOffline);
    if (atShowSyncsInFlight.get(showId)?.operation === operation) {
      atShowSyncsInFlight.delete(showId);
    }
  };
  void operation.then(forget, forget);
  // Listeners wait for the table syncs themselves to finish, even after an abort.
  void run.underlyingSettled.then(() => {
    for (const listener of [...(syncSettledListeners.get(showId) ?? [])]) listener();
  });
  return operation;
}

/**
 * Remove the local rows of classes a reconcile signal says were deleted or moved, which no
 * download removes. Reads nothing from the server.
 */
export async function removeReconciledClasses(signals: readonly ShowChangeSignal[]): Promise<void> {
  const classIds = [
    ...new Set(
      signals.flatMap(signal =>
        signal.table === 'classes' &&
        signal.id &&
        (!signal.classIds || signal.classIds.length === 0)
          ? [signal.id]
          : []
      )
    ),
  ];
  // Dirty rows or rows with queued writes are kept: the next full sync reconciles them.
  if (classIds.length > 0) await replicatedClassesTable.deleteRowsIfClean(classIds);
}

/**
 * Pull only the authoritative replica path named by relevant Broadcast signals.
 * Legacy/unscoped signals retain the complete-sync fallback during rolling deploys.
 */
export async function syncAtShowChangeSignals(
  showId: string,
  signals: readonly ShowChangeSignal[]
): Promise<void> {
  const relevant = signals.filter(
    signal => signal.table === 'entries' || signal.table === 'classes'
  );
  if (relevant.length === 0) return;
  await removeReconciledClasses(relevant);
  if (relevant.some(signal => !signal.classIds || signal.classIds.length === 0)) {
    await syncAtShowData(showId);
    return;
  }

  const includesEntries = relevant.some(signal => signal.table === 'entries');
  const classSignals = relevant.filter(signal => signal.table === 'classes');
  const classIds = [...new Set(classSignals.flatMap(signal => signal.classIds ?? []))];
  const trialIds = new Set<string>();

  for (const classId of classIds) {
    const cls = await replicatedClassesTable.getClassById(classId);
    const trialId = cls?.trialId ?? cls?.trial_id;
    if (!trialId) {
      await syncAtShowData(showId);
      return;
    }
    trialIds.add(trialId);
  }

  if (includesEntries) rememberOpenedShow(showId);
  await Promise.all([
    ...(includesEntries
      ? [replicatedEntriesTable.sync(showId), replicatedArmbandsTable.sync()]
      : []),
    ...[...trialIds].map(trialId => replicatedClassesTable.sync(trialId)),
  ]);
}

/**
 * Build the rendered class name from element + level (+ section). Delegates to
 * the shared composeClassTitle; the '-' "no section" sentinel that used to be
 * handled here now lives in resolveClassSection (see entryDisplaySelectors).
 */
function buildClassName(cls: ReplicatedClass | null): string {
  if (!cls) return '';
  // `?? null` because ReplicatedClass fields are `string | undefined` and
  // ClassTitleInput is `string | null` under exactOptionalPropertyTypes.
  return composeClassTitle({
    element: cls.element ?? null,
    level: cls.level ?? null,
    section: cls.section ?? null,
  });
}

/** The armband as a number when it is a plain number (`12`); otherwise null (`12A`, blank). */
function numericArmband(armband: string | number | null | undefined): number | null {
  if (armband == null) return null;
  const text = String(armband).trim();
  return /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * Transform a myK9Show `ReplicatedEntry` (+ its class for header fields) into a
 * ringside `Entry`. See data-transform spec Table 1.
 *
 * Status source: myK9Show has a dedicated `checkInStatus` column (typed
 * `CheckInStatus` = ringside `EntryStatus`), so we use it directly rather than
 * deriving from the lifecycle `entry_status` string the way myK9Q must.
 */
export function transformEntry(
  re: ReplicatedEntry,
  cls: ReplicatedClass | null,
  movedToClassName?: string
): Entry {
  const checkinStatus = re.checkInStatus ?? re.check_in_status;
  const { status, inRing, inLine, lineClosed, notRunning, notRunningReason, awaitingApproval } =
    ringsideEntryRingState(re);
  const finalPlacement = re.finalPlacement ?? re.final_placement;
  const searchTimeSeconds = re.searchTimeSeconds ?? re.search_time_seconds;
  const elementTimeSeconds = re.element_time_seconds;
  const resultText = re.resultStatus ?? re.result_status;
  const faultCount = re.totalFaults ?? re.total_faults;
  const totalPoints = re.totalPoints ?? re.total_points;
  const scoredAt = re.scoringCompletedAt ?? re.scoring_completed_at;
  const areas = cls?.areaCount ?? cls?.area_count ?? re.areas;
  const times = cls ? classAreaTimeSeconds(cls) : undefined;
  const timeLimit = timeLimitString(times?.area1);
  const timeLimit2 = timeLimitString(times?.area2);
  const timeLimit3 = timeLimitString(times?.area3);

  // Optional fields are spread conditionally: under exactOptionalPropertyTypes
  // an optional `field?: T` rejects an explicit `undefined` value, so absent
  // sources are omitted entirely rather than set to undefined.
  return {
    // Identity — string UUIDs pass through directly (post #424).
    id: re.id,
    classId: re.classId ?? re.class_id ?? '',
    actualClassId: re.classId ?? re.class_id ?? '',

    // Competitor number. A missing armband stays null (never 0): ringside renders it as "—".
    // A suffixed one (`12A`) has no number, so it is null here too, never NaN (MYK9-2800).
    armband: numericArmband(re.armband),
    // The issued label orders the queue (`12A` beside 12, MYK9-2630) and is what the card shows.
    ...(re.armband != null ? { armbandLabel: String(re.armband) } : {}),

    callName: re.dogCallName ?? re.dog_call_name ?? '',
    breed: re.dogBreed ?? re.dog_breed ?? '',
    handler: re.handler ?? re.handlerName ?? re.handler_name ?? '',

    isScored: re.isScored ?? re.is_scored ?? false,
    status,
    // Deprecated compat fields.
    // The shared in-ring rule (MYK9-1892), never ring_entry_time: atShowEntryRingState.ts.
    inRing,
    // The queue reads the shared line verdict, not the status word (MYK9-2630).
    inLine,
    ...(lineClosed ? { lineClosed: true } : {}),
    checkedIn: checkinStatus === 'checked-in',
    // Pending: no place in line, so the queue leaves the dog out of "Up next" and dogs-ahead (MYK9-2391).
    ...(awaitingApproval ? { awaitingApproval: true } : {}),

    // Class-derived header fields.
    className: buildClassName(cls),
    section: resolveClassSection(cls?.section),
    element: cls?.element ?? re.element ?? '',
    level: cls?.level ?? re.level ?? '',

    exhibitorOrder: re.runOrder ?? 0,

    // INTENT (Phase 1a spike): /at-show is staff-facing (admin/judge/steward),
    // so result-visibility flags default open. A faithful per-role/timing
    // visibility pass (mirroring myK9Q's getVisibleResultFields) is deferred to
    // the later /at-show UI sprint — do not treat these defaults as the
    // production visibility policy.
    showPlacement: true,
    showQualification: true,
    showTime: true,
    showFaults: true,

    ...(re.jumpHeight != null && { jumpHeight: re.jumpHeight }),
    ...(checkinStatus != null && { checkinStatus }),
    ...(resultText != null && { resultText }),
    ...(searchTimeSeconds != null && { searchTime: String(searchTimeSeconds) }),
    ...(elementTimeSeconds != null && { elementTime: String(elementTimeSeconds) }),
    ...(faultCount != null && { faultCount }),
    ...(finalPlacement != null && { placement: Number(finalPlacement) }),
    // MYK9-2803: an unresolved ribbon tie has no decided order until the flip is recorded.
    ...(isUnresolvedTie(re.placementTie ?? re.placement_tie) && { placementTied: true }),
    ...(totalPoints != null && { totalPoints }),
    ...(scoredAt != null && { scoredAt }),
    // ring_entry_time is passed through as a TIMESTAMP only (ringside derives the class's actual
    // start time from it). In-ring is decided above from `status` and never from this stamp,
    // so a leftover stamp cannot make a dog look in the ring (MYK9-1892).
    ...(re.ring_entry_time != null && { ringEntryTime: re.ring_entry_time }),
    ...(re.ring_exit_time != null && { ringExitTime: re.ring_exit_time }),
    ...(re.disqualification_reason != null && { nqReason: re.disqualification_reason }),
    ...(timeLimit != null && { timeLimit }),
    ...(timeLimit2 != null && { timeLimit2 }),
    ...(timeLimit3 != null && { timeLimit3 }),
    ...(areas != null && { areas }),
    // MYK9-1162: server-computed; absent or unknown reads as not held.
    ...(notRunning && { notRunningByEntryStatus: true }),
    ...(notRunningReason && { notRunningReason }),
    ...(movedToClassName && { movedToClassName }),
    ...((re.awaitingRegistrationNumber ?? re.awaiting_registration_number) === true && {
      awaitingRegistrationNumber: true,
    }),
  };
}

/**
 * Build ringside `ClassInfo` from a myK9Show class (+ optional trial join +
 * the already-transformed entries for header fallbacks). See spec Table 2.
 *
 * MYK9-645: the counts come from `accountingEntries` -- the REPLICATED rows, not
 * the transformed ringside ones -- because the canonical rule reads
 * `entry_status`, `check_in_status`, `result_status` and `deleted_at`, and
 * `transformEntry` collapses those into a single display `status` that cannot
 * tell `moved` or `not_accepted` from a live runner. Required, not optional, so
 * a caller cannot silently fall back to raw `entries.length`.
 */
/** Registry for ribbon colours only; an unknown id must not take the class page down. */
function safeRegistryId(trial: ReplicatedTrial | null): string {
  try {
    return getTrialRegistry(trial).id;
  } catch {
    return 'AKC';
  }
}

export function buildClassInfo(
  cls: ReplicatedClass,
  trial: ReplicatedTrial | null,
  entries: Entry[],
  accountingEntries: (EntryAccountingFields & { id: string })[],
  perAreaMaxTimes = false
): ClassInfo {
  const trialId = cls.trialId ?? cls.trial_id;
  const trialNumber = trial?.trialNumber ?? trial?.trial_number;
  const areas = cls.areaCount ?? cls.area_count;
  const times = classAreaTimeSeconds(cls);
  const timeLimit = timeLimitString(times.area1);
  const timeLimit2 = timeLimitString(times.area2);
  const timeLimit3 = timeLimitString(times.area3);
  const resultsReleasedAt = cls.resultsReleasedAt ?? cls.results_released_at;
  const counts = countEntryAccounting(accountingEntries);

  return {
    className: buildClassName(cls),
    element: cls.element ?? '',
    level: cls.level ?? '',
    section: resolveClassSection(cls.section),
    trialDate: trial?.date ?? trial?.trial_date ?? entries[0]?.trialDate ?? '',
    judgeName: isUnsetJudgeName(cls.judgeName) ? 'No Judge Assigned' : cls.judgeName!.trim(),
    actualClassId: cls.id,
    // Resolved visibility-cascade values, denormalized onto ReplicatedClass at
    // sync time so they survive offline (Phase 1h). Fall back to enabled/
    // 'standard' when a row hasn't been enriched yet (e.g. pre-migration cache).
    selfCheckin: cls.selfCheckinEnabled ?? true,
    // Ribbon colours differ by registry (MYK9-1086); read via the helper, never the raw column.
    registry: safeRegistryId(trial),
    classStatus: cls.classStatus ?? 'pending',
    ...buildRingsideStatusInfo(cls, getTrialTimezone(trial)),
    totalEntries: counts.expected,
    completedEntries: counts.accounted,
    // Hand the SAME pair to the ringside Pending/Completed tabs (MYK9-645).
    // The tabs used to re-derive from the transformed entries array, which has
    // already lost the lifecycle fields, so one screen showed two answers --
    // "0 of 65 completed" in the class details beside "Pending 66".
    statusCounts: {
      pending: counts.expected - counts.accounted,
      completed: counts.accounted,
    },
    // ...and the per-entry group from the SAME predicates, so the package can
    // put each ROW in the group its badge counts it in. Without this the badge
    // said 65 over 66 rows (MYK9-645).
    entryClassification: classifyEntries(accountingEntries),
    visibilityPreset: (cls.visibilityPreset as ClassInfo['visibilityPreset']) ?? 'standard',

    ...(cls.isScoringFinalized !== undefined && {
      isScoringFinalized: cls.isScoringFinalized,
    }),
    ...(resultsReleasedAt !== undefined && { resultsReleasedAt }),
    ...(cls.judgeSignedOffAt !== undefined && { judgeSignedOffAt: cls.judgeSignedOffAt }),
    ...(cls.actual_start_time != null && { actualStartTime: cls.actual_start_time }),
    ...(cls.actual_end_time != null && { actualEndTime: cls.actual_end_time }),
    ...(trialId != null && { trialId }),
    ...(trial?.name && { trialName: trial.name }),
    ...(trialNumber != null && { trialNumber: String(trialNumber) }),
    ...(timeLimit != null && { timeLimit }),
    ...(timeLimit2 != null && { timeLimit2 }),
    ...(timeLimit3 != null && { timeLimit3 }),
    ...(areas != null && { areas }),
    ...(perAreaMaxTimes && { perAreaMaxTimes }),
    ...(cls.hidesKnown != null && { hidesKnown: cls.hidesKnown }),
    ...(cls.distractionCount != null && { distractionCount: cls.distractionCount }),
  };
}

async function fetchClassData(
  classId: string,
  showId: string
): Promise<{
  cls: ReplicatedClass | null;
  trial: ReplicatedTrial | null;
  entries: Entry[];
  rawEntries: ReplicatedEntry[];
  perAreaMaxTimes: boolean;
}> {
  // MYK9-1779: a list mounted by leaving a scoresheet reads after the dog is put back.
  await settleRingRestores();
  const stored = await replicatedClassesTable.getClassById(classId);
  // MYK9-3796: a class finished here with scores still to send reads Completed.
  const cls = stored && (await withDeviceFinish(stored));
  // MYK9-2477: a soft-deleted row (an undone move) is not a dog at the ring; it is never listed.
  // MYK9-3733: an unpaid offer or wait-listed entry is not a dog of the class yet (MYK9-3748).
  const rawEntries = (await replicatedEntriesTable.getEntriesByClass(classId)).filter(
    re => (re.deletedAt ?? re.deleted_at) == null && !isNotYetInClass(re)
  );
  const armbandMaps = buildShowArmbandMaps(await replicatedArmbandsTable.getByShow(showId));
  // The destination name is a nicety: a failed show-wide read must not lose the entries, so the
  // badge falls back to the plain "Moved" (MYK9-1940).
  const movedTo = await resolveMovedDestinationNames(rawEntries, showId).catch(
    () => new Map<string, string>()
  );
  const entries = rawEntries.map(re =>
    transformEntry(
      { ...re, armband: resolveEntryArmband(re, armbandMaps) ?? undefined },
      cls,
      movedTo.get(re.id)
    )
  );
  const trial =
    (cls?.trialId ?? cls?.trial_id)
      ? await replicatedTrialsTable.getTrialById((cls?.trialId ?? cls?.trial_id) as string)
      : null;
  // The AKC Scent Work and ASCA sheets time each area against its own max
  // (MYK9-1098, MYK9-1103). Nationals splits one total; UKC is one area.
  const sheet = cls
    ? await scoresheetKeyForClass(cls.trialId ?? cls.trial_id, cls.name ?? '')
    : null;
  return {
    cls,
    trial,
    entries,
    rawEntries,
    perAreaMaxTimes: sheet === 'AKC_SCENT_WORK' || sheet === 'ASCA_SCENT_DETECTION',
  };
}

/**
 * Assemble the `EntryListDataDependencies` bag the ringside `useEntryListData`
 * hook consumes. Pure factory — no React; the host shim wires it in.
 */
export function createAtShowDataDependencies(): Pick<
  EntryListDataDependencies,
  | 'fetchSingleClass'
  | 'fetchCombinedClasses'
  | 'forceSyncEntriesAndClasses'
  | 'subscribeToReplicationChanges'
> {
  return {
    fetchSingleClass: async (classId, showId): Promise<EntryListData> => {
      const { cls, trial, entries, rawEntries, perAreaMaxTimes } = await fetchClassData(
        classId,
        showId
      );
      return {
        entries,
        classInfo: cls ? buildClassInfo(cls, trial, entries, rawEntries, perAreaMaxTimes) : null,
      };
    },

    fetchCombinedClasses: async (classIdA, classIdB, showId): Promise<EntryListData> => {
      const a = await fetchClassData(classIdA, showId);
      const b = await fetchClassData(classIdB, showId);
      const entries = [...a.entries, ...b.entries];
      const rawEntries = [...a.rawEntries, ...b.rawEntries];
      // Combined view uses class A as the header source (mirrors myK9Q).
      //
      // COMPLETION is the exception, and it has to be, because this one
      // `classInfo` now feeds a completion view that renders over BOTH
      // sections (MYK9-260). Section A finishing first is the normal case --
      // A and B run together but are scored and released separately -- so
      // carrying A's flags through would celebrate the combined ring, and
      // publish a combined podium, while B was still in the ring. Both
      // sections must be finalized and released; the released-at stamp is the
      // LATER of the two, i.e. the moment the pair actually became complete.
      const bothFinalized = Boolean(a.cls?.isScoringFinalized && b.cls?.isScoringFinalized);
      const releasedA = a.cls?.resultsReleasedAt ?? a.cls?.results_released_at ?? null;
      const releasedB = b.cls?.resultsReleasedAt ?? b.cls?.results_released_at ?? null;
      const bothReleasedAt =
        releasedA && releasedB ? (releasedA > releasedB ? releasedA : releasedB) : null;
      // MYK9-2709: the pair is final only once the judge has initialled both sections.
      const signedA = a.cls?.judgeSignedOffAt ?? null;
      const signedB = b.cls?.judgeSignedOffAt ?? null;
      const bothSignedOffAt = signedA && signedB ? (signedA > signedB ? signedA : signedB) : null;

      const classInfo = a.cls
        ? {
            ...buildClassInfo(a.cls, a.trial, entries, rawEntries, a.perAreaMaxTimes),
            // Both sections are listed, so the header names the pair like the class card does.
            ...(a.cls.element && a.cls.level
              ? { className: buildCombinedClassName(a.cls.element, a.cls.level) }
              : {}),
            actualClassIdA: classIdA,
            actualClassIdB: classIdB,
            judgeNameB: isUnsetJudgeName(b.cls?.judgeName)
              ? 'No Judge Assigned'
              : b.cls!.judgeName!.trim(),
            isScoringFinalized: bothFinalized,
            resultsReleasedAt: bothReleasedAt,
            judgeSignedOffAt: bothSignedOffAt,
            sectionJudgeSignedOffAt: { A: signedA, B: signedB },
          }
        : null;
      return { entries, classInfo: withCombinedStatusLabel(classInfo, a.cls, b.cls, a.trial) };
    },

    forceSyncEntriesAndClasses: async (licenseKey): Promise<void> => {
      // Offline-first contract: rejection is expected offline; the hook
      // swallows it and falls back to cached data. We surface failures by
      // resolving (sync internally logs), matching myK9Q's Promise.all shape.
      await syncAtShowData(licenseKey);
    },

    subscribeToReplicationChanges: (callback): (() => void) => {
      // The table's first callback is also important: a background sync can
      // finish after the React Query read but before this subscription binds.
      // Invalidating from that current snapshot closes the race without
      // waiting for a second replication change.
      const unsubscribeEntries = replicatedEntriesTable.subscribe(() => callback());
      const unsubscribeClasses = replicatedClassesTable.subscribe(() => callback());
      const unsubscribeArmbands = replicatedArmbandsTable.subscribe(() => callback());
      const unsubscribeDeviceFinish = subscribeDeviceFinish(() => callback());

      return () => {
        unsubscribeEntries();
        unsubscribeClasses();
        unsubscribeArmbands();
        unsubscribeDeviceFinish();
      };
    },
  };
}
