import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOnlineStatus } from '@/lib/networkUtils';
import { supabase } from '@/services/database/supabaseClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import { queryKeys } from '@/lib/queryClient';
import { withReplicationFallback } from '@/services/database/_shared/replication-fallback';
import {
  replicatedJudgeAssignmentsTable,
  replicatedClassesTable,
  replicatedEntriesTable,
  type ReplicatedClass,
  type ReplicatedEntry,
  type ReplicatedJudgeAssignment,
} from '@/services/replication';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';
import {
  ACTIVE_JUDGE_ASSIGNMENT_STATUSES,
  isActiveJudgeAssignmentStatus,
} from '@/services/database/judges/assignmentStatus';
import { zonedWallTimeToInstant, type JudgeClass } from '@/pages/judgeStatsUtils';
import { decorateWithShowTrialLabels } from './judgeShowTrialLabels';
import { withoutDraftShows, withoutLiveDraftShows } from './judgeDraftShows';
import { getTrialTimezone } from '@/features/registries';
import { instantToClockTime } from '@/features/show-map/cockpit/cockpitTime';
import { buildJudgeEntryCountsByClass, type JudgeEntryCounts } from './judgeEntryCounts';

const DEFAULT_TIMEZONE = 'America/New_York';

/** Columns selected by the PostgREST fallback — pinned by a test to catch embed drift. */
export const JUDGE_ASSIGNMENTS_SELECT = `
  id,
  class_id,
  show_id,
  status,
  classes (
    id,
    name,
    element,
    level,
    status,
    start_time,
    revised_expected_start,
    ring,
    total_entries_count,
    checked_in_count,
    scored_count,
    trial_id,
    trials (
      id,
      date,
      timezone,
      show_id
    )
  )
`;

/** Raw row shape from the judge_assignments → classes → trials join. */
export interface JudgeAssignmentRow {
  id: string;
  class_id: string | null;
  show_id: string | null;
  status: string | null;
  classes: {
    id: string;
    name: string;
    element: string | null;
    level: string | null;
    status: string | null;
    start_time: string | null;
    revised_expected_start?: string | null;
    ring?: string | null;
    total_entries_count: number | null;
    checked_in_count: number | null;
    scored_count: number | null;
    trial_id: string;
    trials: { id: string; date: string; timezone: string | null; show_id: string } | null;
  } | null;
}

/**
 * classes.start_time is a Postgres TIME ("HH:MM:SS") in the trial's local zone;
 * resolve it to the correct absolute instant so sorting and the next-class
 * countdown are right regardless of the viewing device's timezone. Tolerates a
 * full ISO timestamp (already absolute) in case the column shape ever changes.
 */
export function parseScheduledTime(
  trialDate: string,
  startTime: string | null,
  timeZone: string
): Date {
  if (startTime?.includes('T')) return new Date(startTime);
  const time = startTime && /^\d{1,2}:\d{2}/.test(startTime) ? startTime : '00:00:00';
  return zonedWallTimeToInstant(trialDate, time, timeZone);
}

/** True when start_time carries a real clock time (not null/empty), so the UI may show it. */
export function hasStartTime(startTime: string | null): boolean {
  return !!startTime && (startTime.includes('T') || /^\d{1,2}:\d{2}/.test(startTime));
}

/**
 * MYK9-3601: an announced expected start wins over the scheduled time, as ringside
 * shows it. Only its clock time counts: moving a trial day leaves the stored instant
 * on the old date.
 */
function scheduleFields(
  trialDate: string,
  startTime: string | null,
  expectedStart: string | null | undefined,
  timeZone: string
): Pick<JudgeClass, 'scheduledTime' | 'hasStartTime' | 'isExpectedStart'> {
  const expectedClock = instantToClockTime(expectedStart, timeZone);
  const shown = expectedClock || startTime;
  return {
    scheduledTime: parseScheduledTime(trialDate, shown, timeZone),
    hasStartTime: hasStartTime(shown),
    isExpectedStart: !!expectedClock,
  };
}

function toDashboardStatus(classStatus: string | null): JudgeClass['status'] {
  if (classStatus === 'completed') return 'completed';
  if (classStatus === 'in_progress') return 'in-progress';
  return 'pending'; // upcoming / setup / null
}

/** Returns null for rows that can't be judged: no class/trial attached, or class cancelled. */
export function mapAssignmentRowToJudgeClass(row: JudgeAssignmentRow): JudgeClass | null {
  const cls = row.classes;
  const trial = cls?.trials;
  if (!cls || !trial) return null;
  if (cls.status === 'cancelled') return null;

  const trialTimezone = getTrialTimezone(trial);

  return {
    id: row.id,
    showId: row.show_id ?? trial.show_id,
    trialId: cls.trial_id,
    classId: row.class_id ?? cls.id,
    name: cls.name,
    element: cls.element ?? '',
    level: cls.level ?? '',
    trialDate: trial.date,
    trialTimezone,
    ...scheduleFields(trial.date, cls.start_time, cls.revised_expected_start, trialTimezone),
    ringNumber: cls.ring ?? null,
    totalEntries: cls.total_entries_count ?? 0,
    checkedInEntries: cls.checked_in_count ?? 0,
    completedEntries: cls.scored_count ?? 0,
    status: toDashboardStatus(cls.status),
  };
}

/**
 * Map a replicated (denormalized) assignment row to a JudgeClass. Returns null
 * when the class/trial snapshot isn't present yet (show-level assignment, or a
 * fresh local row not re-synced) or the class is cancelled.
 */
export function mapReplicatedAssignmentToJudgeClass(
  a: ReplicatedJudgeAssignment
): JudgeClass | null {
  if (!a.classId || !a.className || !a.trialDate || !a.trialId) return null;
  if (a.classStatus === 'cancelled') return null;

  return {
    id: a.id,
    showId: a.showId ?? '',
    trialId: a.trialId,
    classId: a.classId,
    name: a.className,
    element: a.classElement ?? '',
    level: a.classLevel ?? '',
    trialDate: a.trialDate,
    trialTimezone: a.trialTimezone ?? DEFAULT_TIMEZONE,
    ...scheduleFields(
      a.trialDate,
      a.classStartTime,
      a.classRevisedExpectedStart,
      a.trialTimezone ?? DEFAULT_TIMEZONE
    ),
    ringNumber: a.classRing ?? null,
    totalEntries: a.classTotalEntries ?? 0,
    checkedInEntries: a.classCheckedInCount ?? 0,
    completedEntries: a.classScoredCount ?? 0,
    status: toDashboardStatus(a.classStatus),
  };
}

/**
 * MYK9-3601: the start times on the live class row replace the snapshot's, so a time
 * posted, moved or cleared after the snapshot shows. A field the row does not carry
 * keeps the snapshot's.
 */
function withLiveStartTimes(
  a: ReplicatedJudgeAssignment,
  live: ReplicatedClass | undefined
): ReplicatedJudgeAssignment {
  if (!live) return a;
  return {
    ...a,
    // The key is present with `undefined` when the server's start_time is null.
    ...('startTime' in live && { classStartTime: live.startTime ?? null }),
    ...(live.revisedExpectedStart !== undefined && {
      classRevisedExpectedStart: live.revisedExpectedStart,
    }),
  };
}

function sortBySchedule(classes: JudgeClass[]): JudgeClass[] {
  return [...classes].sort((a, b) => a.scheduledTime.getTime() - b.scheduledTime.getTime());
}

interface EntryCountsSnapshot {
  countsByClassId: Map<string, JudgeEntryCounts>;
}

async function loadEntryCountsForShow(showId: string): Promise<EntryCountsSnapshot | null> {
  if (!showId) return null;

  // Sync is a read-only replication refresh. If the network is down, a known
  // local scope can still be used; an unscoped empty cache remains unavailable.
  try {
    await replicatedEntriesTable.sync(showId);
  } catch {
    // Use whatever scoped rows/metadata are already cached below.
  }

  try {
    const [entries, scopeSynced] = await Promise.all([
      replicatedEntriesTable.getEntriesByShow(showId),
      hasShowEntriesSynced(showId, replicatedEntriesTable),
    ]);
    // Rows alone are not the show: one local write stores one row (MYK9-746).
    if (!scopeSynced) return null;
    return { countsByClassId: buildJudgeEntryCountsByClass(entries as ReplicatedEntry[]) };
  } catch {
    return null;
  }
}

async function decorateWithCanonicalEntryCounts(assignments: JudgeClass[]): Promise<JudgeClass[]> {
  const showIds = [...new Set(assignments.map(assignment => assignment.showId).filter(Boolean))];
  const snapshots = await Promise.all(
    showIds.map(async showId => [showId, await loadEntryCountsForShow(showId)] as const)
  );
  const byShowId = new Map(snapshots);

  return assignments.map(assignment => {
    const snapshot = byShowId.get(assignment.showId);
    if (!snapshot) return { ...assignment, entryCountsAvailable: false };
    const counts =
      snapshot.countsByClassId.get(assignment.classId) ??
      ({ totalEntries: 0, checkedInEntries: 0, completedEntries: 0 } satisfies JudgeEntryCounts);
    return { ...assignment, ...counts, entryCountsAvailable: true };
  });
}

async function fetchFromPostgrest(personId: string): Promise<JudgeClass[]> {
  const { data: rows, error } = await supabase
    .from('judge_assignments')
    .select(JUDGE_ASSIGNMENTS_SELECT)
    .eq('person_id', personId)
    .in('status', [...ACTIVE_JUDGE_ASSIGNMENT_STATUSES]);

  if (error) throw error;

  return sortBySchedule(
    (rows ?? []).map(mapAssignmentRowToJudgeClass).filter((c): c is JudgeClass => c !== null)
  );
}

/**
 * Offline-first read of the judge's class assignments. Reads the
 * globally-synced, denormalized replication store first so the dashboard — and
 * the Start/Continue path into ringside — survive a venue network drop; falls
 * back to a live PostgREST query when the store is cold or unavailable.
 */
export async function fetchJudgeAssignments(personId: string): Promise<JudgeClass[]> {
  return withReplicationFallback(
    async () => {
      const all = await replicatedJudgeAssignmentsTable.getAllOrThrow();
      // Cold store (initial sync hasn't landed) — defer to the live query so a
      // judge with assignments never sees a false empty state on first load.
      if (all.length === 0) return withoutLiveDraftShows(await fetchFromPostgrest(personId));

      // The embedded class snapshot rides the judge_assignments cursor, which
      // does NOT advance on class-only scoring updates. Overlay live mutable
      // fields from the classes store (re-synced per-show on its own cursor) so
      // the active ring shows current status/progress; fall back to the snapshot
      // for shows the judge hasn't entered (class not yet replicated).
      // Fails open on purpose: the assignment rows carry their own class
      // snapshot, so an unreadable classes store only loses the live overlay
      // and the judge still sees their classes offline (MYK9-774).
      const liveClasses = await replicatedClassesTable.getAllOrThrow().catch(() => []);
      const liveByClassId = new Map(liveClasses.map(c => [c.id, c]));

      const mine = all
        .filter(a => a.personId === personId && isActiveJudgeAssignmentStatus(a.status))
        .map(a => {
          const live = a.classId ? liveByClassId.get(a.classId) : undefined;
          const jc = mapReplicatedAssignmentToJudgeClass(withLiveStartTimes(a, live));
          if (!jc) return null;
          if (!live) return jc;
          // A class cancelled after the snapshot was taken should disappear.
          if (live.classStatus === 'cancelled') return null;
          return {
            ...jc,
            status: toDashboardStatus(live.classStatus ?? null),
            totalEntries: live.totalEntriesCount ?? jc.totalEntries,
            checkedInEntries: live.checkedInCount ?? jc.checkedInEntries,
            completedEntries: live.scoredCount ?? jc.completedEntries,
            // MYK9-3294: a ring posted or cleared after the snapshot; null is a real clear.
            ...(live.ring !== undefined && { ringNumber: live.ring }),
          };
        })
        .filter((c): c is JudgeClass => c !== null);

      return sortBySchedule(
        await decorateWithShowTrialLabels(
          await decorateWithCanonicalEntryCounts(await withoutDraftShows(mine))
        )
      );
    },
    async () =>
      decorateWithShowTrialLabels(
        await decorateWithCanonicalEntryCounts(
          await withoutLiveDraftShows(await fetchFromPostgrest(personId))
        )
      ),
    'judge_assignments',
    'select_dashboard_assignments'
  );
}

export interface JudgeAssignmentsResult {
  assignments: JudgeClass[];
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: string | null;
  refetch: () => void;
  /** Set while there is no person to read for and waiting will not supply one (MYK9-3603). */
  identity: {
    problem: 'missing' | 'failed' | null;
    retrying: boolean;
    /** Left out when pressing could do nothing (no connection). */
    retry: (() => void) | undefined;
  };
}

/** All confirmed/invited class assignments for the signed-in judge, sorted by scheduled time. */
export function useJudgeAssignments(): JudgeAssignmentsResult {
  // `personId`, not `userWithRoles.databaseUserId`: it is cached on the device, so a
  // cold offline start still knows whose classes to read (MYK9-3512).
  const { personId, personIdentityState, personIdentityLookup } = useAuthContext();
  const isOnline = useOnlineStatus();
  const [hadProblem, setHadProblem] = useState(false);

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: queryKeys.judges.assignments(personId ?? ''),
    enabled: !!personId,
    // Class status changes while the judge is in the ring; refresh on every
    // return to the dashboard so "Continue Judging" doesn't go stale.
    refetchOnMount: 'always',
    // MYK9-3512: the read starts on the device, so it must run with no connection too.
    networkMode: 'always',
    queryFn: () => fetchJudgeAssignments(personId ?? ''),
  });

  // With no person the read is switched off and stays pending. A missing record is
  // an answer; a failed or offline lookup counts once nothing is in flight. Once
  // shown, the problem stays up through later lookups, so a retry or a background
  // re-check does not put the page back to loading.
  const missing = !personId && personIdentityState === 'missing';
  const failed =
    !personId &&
    !personIdentityLookup?.fetching &&
    (personIdentityLookup?.failed === true || !isOnline);
  if ((missing || failed) && !hadProblem) setHadProblem(true);
  const retrying = !personId && hadProblem && personIdentityLookup?.fetching === true;
  const problem = missing ? ('missing' as const) : failed || retrying ? ('failed' as const) : null;
  const retryIdentity = () => {
    personIdentityLookup?.retry();
  };

  // Loading means "not answered yet", so the empty state only follows a real
  // answer (MYK9-3512). `isPending` covers the disabled query while personId
  // is still resolving, and a retry React Query is holding back; its `isLoading`
  // is false in both.
  return {
    assignments: data ?? [],
    isLoading: isPending,
    isFetching,
    isError,
    error: error instanceof Error ? error.message : error ? String(error) : null,
    refetch,
    identity: { problem, retrying, retry: isOnline ? retryIdentity : undefined },
  };
}
