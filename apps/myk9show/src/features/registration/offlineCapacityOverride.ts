import { onlineManager } from '@tanstack/react-query';
import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedJudgeAssignmentsTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { requireShowEntriesSynced } from '@/services/database/entries/requireShowEntriesSynced';
import { rowsOrThrow } from '@/services/database/_shared/readRows';
import { showStructureCoverage } from '@/features/offline-readiness/showStructureScopes';
import { refreshShowStructureForRead } from './refreshShowStructureForRead';
import { SEAT_HOLDING_ENTRY_STATUSES } from '@/utils/waitlistCountSelectors';
import {
  classLimitKey,
  countEntry,
  judgeDayLimitKey,
  SHOW_LIMIT_KEY,
  trialLimitKey,
  type CapacityLimits,
  type CapacitySelection,
  type EntryCount,
} from './entryCapacity';
import { CAPACITY_UNREADABLE, STRUCTURE_NOT_LOADED } from './offlineLateEntryCopy';

interface CapacityClass {
  id: string;
  trialId?: string | undefined;
  maxEntries?: number | undefined;
}

interface CapacityTrial {
  id: string;
  date: string;
  /** MYK9-3672: the trial's own entry limit; unset means none. */
  maxTotalEntries?: number | null | undefined;
}

interface CapacityAssignment {
  classId: string | null;
  personId: string;
  status: string | null;
  dayCapacityOverride?: number | null | undefined;
}

interface CapacityEntry {
  classId?: string | undefined;
  entryStatus?: string | undefined;
  entry_status?: string | undefined;
  status?: string | undefined;
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;
}

export interface OfflineCapacityCounts {
  classes: CapacityClass[];
  trials: CapacityTrial[];
  assignments: CapacityAssignment[];
  entries: CapacityEntry[];
  defaultJudgeDayCapacity: number;
  /** MYK9-3666: the show's total entry limit; at it every class is full, as on the server. */
  maxTotalEntries?: number | undefined;
}

function consumesCapacity(entry: CapacityEntry): boolean {
  if (entry.deletedAt || entry.deleted_at) return false;
  return SEAT_HOLDING_ENTRY_STATUSES.has(
    entry.entryStatus ?? entry.entry_status ?? entry.status ?? ''
  );
}

/** The limits as this device's own copy knows them (`evaluate_entry_capacity`'s, minus cart holds). */
function limitsOnDevice({
  classes,
  trials,
  assignments,
  entries,
  defaultJudgeDayCapacity,
  maxTotalEntries = 0,
}: OfflineCapacityCounts): CapacityLimits {
  const trialById = new Map(trials.map(trial => [trial.id, trial]));
  const classCounts = new Map<string, number>();
  for (const entry of entries.filter(consumesCapacity)) {
    if (entry.classId) classCounts.set(entry.classId, (classCounts.get(entry.classId) ?? 0) + 1);
  }

  const limitsOf = new Map<string, Set<string>>();
  const capacities = new Map<string, number>();
  const dateOf = new Map<string, string>();
  for (const { id, trialId, maxEntries = 0 } of classes) {
    const limits = new Set<string>();
    limitsOf.set(id, limits);
    if (maxEntries > 0) {
      limits.add(classLimitKey(id));
      capacities.set(classLimitKey(id), maxEntries);
    }
    // A removed class, or another show's, holds no show spot (show_entry_total_remaining).
    const trial = trialId ? trialById.get(trialId) : undefined;
    if (!trial?.date) continue;
    dateOf.set(id, trial.date);
    const trialLimit = trial.maxTotalEntries ?? 0;
    if (trialLimit > 0) {
      limits.add(trialLimitKey(trial.id));
      capacities.set(trialLimitKey(trial.id), trialLimit);
    }
    if (maxTotalEntries > 0) {
      limits.add(SHOW_LIMIT_KEY);
      capacities.set(SHOW_LIMIT_KEY, maxTotalEntries);
    }
  }

  const dayOverrides = new Map<string, number>();
  for (const { classId, personId, status, dayCapacityOverride } of assignments) {
    const date = classId ? dateOf.get(classId) : undefined;
    if (status !== 'confirmed' || !classId || !date) continue;
    const judgeDay = judgeDayLimitKey(personId, date);
    limitsOf.get(classId)?.add(judgeDay);
    if (dayCapacityOverride != null) {
      dayOverrides.set(
        judgeDay,
        Math.max(dayOverrides.get(judgeDay) ?? dayCapacityOverride, dayCapacityOverride)
      );
    }
    capacities.set(judgeDay, dayOverrides.get(judgeDay) ?? defaultJudgeDayCapacity);
  }

  const spotsLeft = new Map(capacities);
  for (const [classId, count] of classCounts) {
    for (const limit of limitsOf.get(classId) ?? []) {
      spotsLeft.set(limit, (spotsLeft.get(limit) ?? 0) - count);
    }
  }
  return { spotsLeft, limitsOf };
}

/**
 * The entry counted against this device's own entries, for the class step and the save alike, so
 * what she is asked is what is written.
 */
export function countOfflineEntry({
  selections,
  ...counts
}: OfflineCapacityCounts & { selections: readonly CapacitySelection[] }): EntryCount {
  return countEntry(limitsOnDevice(counts), selections);
}

async function readCapacityInputs(showId: string) {
  // Every count below comes from a device read, and getAll() hands back [] for
  // a failed one: a full class or judge-day would then count as open and the
  // entry be recorded as within capacity, a fact the server keeps (MYK9-772,
  // MYK9-774). A failed read stops the entry with a message the desk can act
  // on instead.
  // MYK9-788: the show-scoped reads go through the show index. Scanning every
  // show's entries on a tablet holding many shows could hit the read timeout
  // on every retry. Classes carry no showId and stay a whole-table read; that
  // table is a fraction of entries' size.
  const [show, classes, trials, assignments, entries] = await Promise.all([
    replicatedShowsTable.getShowById(showId),
    rowsOrThrow(replicatedClassesTable.getAllWithStatus(), CAPACITY_UNREADABLE),
    rowsOrThrow(replicatedTrialsTable.getByShowWithStatus(showId), CAPACITY_UNREADABLE).then(rows =>
      rows.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    ),
    rowsOrThrow(replicatedJudgeAssignmentsTable.getByShowWithStatus(showId), CAPACITY_UNREADABLE),
    rowsOrThrow(replicatedEntriesTable.getByShowWithStatus(showId), CAPACITY_UNREADABLE),
  ]);
  return { show, classes, trials, assignments, entries };
}

type CapacityInputs = Awaited<ReturnType<typeof readCapacityInputs>>;

/**
 * MYK9-788: a cold but readable classes, trials, shows or judge-assignments
 * replica reads as "no class, so nothing is full; no trial date or judge, so
 * no judge-day; no show, so the default capacity" and would record
 * capacity_override=false as fact. A judge-day spans classes the desk never
 * selected, so the whole structure must be on the device, by the same test the
 * offline-ready badge uses, and every selected class must belong to it.
 */
async function missingShowStructure(
  showId: string,
  { classes, trials }: CapacityInputs,
  classIds: readonly string[]
): Promise<{ show: boolean; assignments: boolean } | null> {
  const coverage = await showStructureCoverage(showId).catch(() => {
    throw new Error(CAPACITY_UNREADABLE);
  });
  const showTrialIds = new Set(trials.map(trial => trial.id));
  const classesById = new Map(classes.map(entryClass => [entryClass.id, entryClass]));
  const selectionOutsideShow = classIds.some(classId => {
    const trialId = classesById.get(classId)?.trialId;
    return !trialId || !showTrialIds.has(trialId);
  });
  const cold =
    !coverage.show ||
    !coverage.trials ||
    !coverage.classes ||
    !coverage.assignments ||
    selectionOutsideShow;
  return cold ? { show: !coverage.show, assignments: !coverage.assignments } : null;
}

/** Loads what the counts need, or throws a sentence the desk can act on. */
export async function loadOfflineCapacityCounts(
  showId: string,
  classIds: readonly string[]
): Promise<OfflineCapacityCounts> {
  // MYK9-761: counts from a never-synced show would call a full class open and
  // record the entry as within capacity. The submission surfaces the error.
  await requireShowEntriesSynced(showId);
  let inputs = await readCapacityInputs(showId);
  const missing = await missingShowStructure(showId, inputs, classIds);
  if (missing) {
    // Online, give the show's structure one bounded sync, as MYK9-761 does for
    // entries; offline there is nothing to wait for.
    if (!onlineManager.isOnline()) throw new Error(STRUCTURE_NOT_LOADED);
    await refreshShowStructureForRead(showId, missing);
    inputs = await readCapacityInputs(showId);
    if (await missingShowStructure(showId, inputs, classIds)) {
      throw new Error(STRUCTURE_NOT_LOADED);
    }
  }
  const { show, classes, trials, assignments, entries } = inputs;

  return {
    classes,
    trials,
    assignments,
    entries,
    defaultJudgeDayCapacity: show?.defaultJudgeDayCapacity ?? 125,
    maxTotalEntries: show?.maxTotalEntries,
  };
}
