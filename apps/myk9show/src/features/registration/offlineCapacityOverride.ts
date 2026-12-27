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
import { CAPACITY_UNREADABLE, STRUCTURE_NOT_LOADED } from './offlineLateEntryCopy';

interface CapacityClass {
  id: string;
  trialId?: string | undefined;
  maxEntries?: number | undefined;
}

interface CapacityTrial {
  id: string;
  date: string;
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

export interface OfflineCapacitySelection {
  key: string;
  classId: string;
  /** The secretary chose Enter anyway for this line. */
  overLimitChosen?: boolean | undefined;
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

export interface EntryCount {
  /** By line key: the line goes over a limit. */
  overrides: Record<string, boolean>;
  /** Whether one more line in this class, after this entry, would go over a limit. */
  isFull: (classId: string) => boolean;
}

/** Takes the entry's lines one by one, those she already chose to enter over the limit last. */
export function countLines(
  selections: readonly OfflineCapacitySelection[],
  spots: { isFull: (classId: string) => boolean; take: (classId: string) => void }
): EntryCount {
  const overrides: Record<string, boolean> = {};
  for (const { key, classId } of [
    ...selections.filter(selection => !selection.overLimitChosen),
    ...selections.filter(selection => selection.overLimitChosen),
  ]) {
    overrides[key] = spots.isFull(classId);
    spots.take(classId);
  }
  return { overrides, isFull: spots.isFull };
}

/**
 * The one count of an entry against this device's own entries, for the class step and the save
 * alike, so what she is asked is what is written. The lines of the entry use up the spots between
 * them. Lines she already chose to enter over the limit count last: whether the others all fit then
 * depends on no order.
 */
export function countOfflineEntry({
  selections,
  classes,
  trials,
  assignments,
  entries,
  defaultJudgeDayCapacity,
  maxTotalEntries = 0,
}: OfflineCapacityCounts & { selections: readonly OfflineCapacitySelection[] }): EntryCount {
  const classesById = new Map(classes.map(entryClass => [entryClass.id, entryClass]));
  const trialDates = new Map(trials.map(trial => [trial.id, trial.date]));
  const consumingEntries = entries.filter(consumesCapacity);
  const assignmentsByClass = new Map<string, CapacityAssignment[]>();
  const classCounts = new Map<string, number>();
  const judgeDayCounts = new Map<string, number>();
  const judgeDayCapacities = new Map<string, number>();

  let showCount = 0;

  for (const entry of consumingEntries) {
    if (!entry.classId) continue;
    classCounts.set(entry.classId, (classCounts.get(entry.classId) ?? 0) + 1);
    // An entry left in a removed class holds no show spot (show_entry_total_remaining).
    const trialId = classesById.get(entry.classId)?.trialId;
    if (trialId && trialDates.has(trialId)) showCount += 1;
  }

  for (const assignment of assignments) {
    if (assignment.status !== 'confirmed' || !assignment.classId) continue;
    const current = assignmentsByClass.get(assignment.classId) ?? [];
    current.push(assignment);
    assignmentsByClass.set(assignment.classId, current);
  }

  for (const [classId, classAssignments] of assignmentsByClass) {
    const entryClass = classesById.get(classId);
    const trialDate = entryClass?.trialId ? trialDates.get(entryClass.trialId) : undefined;
    if (!trialDate) continue;

    for (const assignment of classAssignments) {
      const judgeDayKey = `${assignment.personId}|${trialDate}`;
      const override = assignment.dayCapacityOverride;
      if (override != null) {
        judgeDayCapacities.set(
          judgeDayKey,
          Math.max(judgeDayCapacities.get(judgeDayKey) ?? override, override)
        );
      }
      judgeDayCounts.set(
        judgeDayKey,
        (judgeDayCounts.get(judgeDayKey) ?? 0) + (classCounts.get(classId) ?? 0)
      );
    }
  }

  const judgeDayKeysOf = (classId: string): string[] => {
    const trialId = classesById.get(classId)?.trialId;
    const trialDate = trialId ? trialDates.get(trialId) : undefined;
    return trialDate
      ? (assignmentsByClass.get(classId) ?? []).map(
          assignment => `${assignment.personId}|${trialDate}`
        )
      : [];
  };
  const isFull = (classId: string): boolean => {
    const maxEntries = classesById.get(classId)?.maxEntries ?? 0;
    return (
      (maxEntries > 0 && (classCounts.get(classId) ?? 0) >= maxEntries) ||
      (maxTotalEntries > 0 && showCount >= maxTotalEntries) ||
      judgeDayKeysOf(classId).some(
        key =>
          (judgeDayCounts.get(key) ?? 0) >= (judgeDayCapacities.get(key) ?? defaultJudgeDayCapacity)
      )
    );
  };

  const take = (classId: string): void => {
    showCount += 1;
    classCounts.set(classId, (classCounts.get(classId) ?? 0) + 1);
    for (const judgeDayKey of judgeDayKeysOf(classId)) {
      judgeDayCounts.set(judgeDayKey, (judgeDayCounts.get(judgeDayKey) ?? 0) + 1);
    }
  };

  return countLines(selections, { isFull, take });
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
