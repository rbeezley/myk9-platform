import { loadEntriesWithDogs, loadUnlistedScoredEntries } from './paperScoresheetData';
import { calculatePlacements, type ScoringEntry } from './types';
import { isTimedTrialType, type PlacementOptions } from '@/features/placements/placementRule';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';

/**
 * How this class ranks, or null when its show or trial cannot be read here: a Nationals class
 * ranked by faults would name the wrong winners, so nobody is placed (as `applyLocalPlacements`).
 */
async function loadPlacementOptions(classId: string): Promise<PlacementOptions | null> {
  try {
    const cls = await replicatedClassesTable.getClassById(classId);
    const trial = cls?.trialId ? await replicatedTrialsTable.getTrialById(cls.trialId) : null;
    const show = trial?.showId ? await replicatedShowsTable.getShowById(trial.showId) : null;
    if (!trial || !show) return null;
    return { isNationals: show.isNationals === true, timed: isTimedTrialType(trial.trialType) };
  } catch {
    return null;
  }
}

/** The class's run list with its placements worked out. */
export async function loadPlacedEntries(classId: string): Promise<ScoringEntry[]> {
  const entries = await loadEntriesWithDogs(classId);
  const unlisted = await loadUnlistedScoredEntries(classId, entries);
  const placed = calculatePlacements(
    [...entries, ...unlisted],
    await loadPlacementOptions(classId)
  );
  return placed.slice(0, entries.length);
}

/**
 * The class's entries after a save or clear has landed, or null when the
 * device cannot read them (MYK9-774). The caller must not keep scoring on the
 * list it already holds: that list still shows the saved dog as it was, so
 * "save and next" could route the judge back to it and the old result would
 * show. Rebuilding results locally would duplicate the scoring rules, so the
 * caller pauses scoring until a read succeeds instead.
 */
export async function refreshEntriesAfterSave(classId: string): Promise<ScoringEntry[] | null> {
  try {
    return await loadPlacedEntries(classId);
  } catch {
    return null;
  }
}

/** Shown in place of the scoresheet while the refreshed list cannot be read. */
export const REFRESH_FAILED_MESSAGE =
  "Saved. This class's list couldn't refresh on this device, so scoring is paused until it does.";
