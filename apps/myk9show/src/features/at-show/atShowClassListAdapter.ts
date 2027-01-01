import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
/**
 * Phase 1h — at-show ClassList data adapter (myK9Show replication → ringside).
 *
 * Fetches a show's trials → classes and maps each `ReplicatedClass` into a
 * ringside `ClassEntry` so the at-show ClassList can render myK9Q-faithful
 * class cards AND reuse ringside's pairing helper (`findPairedSectionedClass`)
 * for Novice Section A/B navigation. Entry counts come from the replicated
 * entries table (offline-first).
 *
 * Not a full ringside ClassList extraction — a lean host-side picker (plan D3).
 */

import type { ClassEntry } from '@myk9/ringside';
import type { SyncMetadata } from '@myk9/replication';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';
import {
  replicatedTrialsTable,
  replicatedClassesTable,
  replicatedEntriesTable,
} from '@/services/replication';
import type { ReplicatedTrial } from '@/services/replication/ReplicatedTrialsTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { gatherShowStructureScopes } from '@/features/offline-readiness/showStructureScopes';
import { isCancelledClassStatus, toRingsideClassStatus } from './ringsideClassStatusMap';
import { getFavoriteClassIdsForTrial } from '@/features/show-today/accountTodayEntries.helpers';
import { composeClassTitle } from '@/services/entryDisplay/entryDisplaySelectors';
import { buildNextUpPreview, type AtShowNextUpPreview } from './atShowNextUpPreview';
import { countEntryAccounting } from '@/features/_shared/entryAccounting';

/** A trial and its classes (mapped to ringside `ClassEntry`), for grouped display. */
export interface AtShowClassGroup {
  trial: ReplicatedTrial;
  classes: ClassEntry[];
  /** Per-class "in ring / next up" row preview, keyed by class id. */
  nextUpByClassId: Map<string, AtShowNextUpPreview>;
  /** Replicated entries per class id, so a combined A & B card can merge both sections' queues. */
  entriesByClassId?: Map<string, ReplicatedEntry[]>;
  /** MYK9-3796: classes whose status was set by hand, which this phone never reads as finished. */
  handSetClassIds?: ReadonlySet<string>;
}

/** Render the class name from element + level (+ section). The '-' "no section" sentinel is handled by resolveClassSection inside composeClassTitle. */
export function buildClassName(cls: ReplicatedClass): string {
  return composeClassTitle({
    element: cls.element ?? null,
    level: cls.level ?? null,
    section: cls.section ?? null,
  });
}

/** Section normalized to 'A'/'B' for pairing, else '' (no pairing). */
function normalizeSection(section: string | undefined): string {
  return section === 'A' || section === 'B' ? section : '';
}

export function toClassEntry(
  cls: ReplicatedClass,
  entries: ReplicatedEntry[],
  favoriteClassIds: Set<string>
): ClassEntry {
  // MYK9-645: the counter is the canonical accounting pair, not raw rows --
  // a withdrawn or pulled entry left in the denominator makes a finished class
  // read as unfinished on the judge's landing screen.
  const counts = countEntryAccounting(entries);

  return {
    id: cls.id,
    element: cls.element ?? '',
    level: cls.level ?? '',
    section: normalizeSection(cls.section),
    class_name: buildClassName(cls),
    class_order: cls.classOrder ?? 0,
    judge_name: isUnsetJudgeName(cls.judgeName) ? 'No Judge Assigned' : cls.judgeName!.trim(),
    entry_count: counts.expected,
    completed_count: counts.accounted,
    // MYK9-1513: status + ring phase + Expected start read back as ringside's eight values.
    class_status: toRingsideClassStatus(cls),
    // MYK9-1847: cancelled has no ringside status value, so it travels as its own fact.
    ...(isCancelledClassStatus(cls.classStatus) ? { is_cancelled: true } : {}),
    // MYK9-1970: the paper fact travels so a phone that holds the class shows the paper line offline.
    ...(cls.scoresOnPaper != null ? { scores_on_paper: cls.scoresOnPaper } : {}),
    ...(cls.ringPhase === 'briefing' && cls.ringPhaseTime
      ? { briefing_time: cls.ringPhaseTime }
      : {}),
    ...(cls.ringPhase === 'break' && cls.ringPhaseTime ? { break_until: cls.ringPhaseTime } : {}),
    is_favorite: favoriteClassIds.has(cls.id),
    ...(cls.ring?.trim() ? { ring: cls.ring.trim() } : {}),
    ...(cls.startTime ? { planned_start_time: cls.startTime } : {}),
    ...(cls.revisedExpectedStart
      ? {
          start_time: cls.revisedExpectedStart,
          revised_expected_start: cls.revisedExpectedStart,
        }
      : cls.startTime
        ? { start_time: cls.startTime }
        : {}),
    ...(cls.actual_start_time ? { actual_start_time: cls.actual_start_time } : {}),
    ...(cls.actual_end_time ? { actual_end_time: cls.actual_end_time } : {}),
    results_released_at: cls.resultsReleasedAt ?? cls.results_released_at ?? null,
    judge_signed_off_at: cls.judgeSignedOffAt ?? null,
    // The card navigates by counts + identity; per-dog detail isn't needed here.
    dogs: [],
  };
}

function groupEntriesByClass(entries: ReplicatedEntry[]): Map<string, ReplicatedEntry[]> {
  const entriesByClass = new Map<string, ReplicatedEntry[]>();
  for (const entry of entries) {
    const classId = entry.classId;
    if (!classId) continue;
    const bucket = entriesByClass.get(classId);
    if (bucket) bucket.push(entry);
    else entriesByClass.set(classId, [entry]);
  }
  return entriesByClass;
}

/**
 * Re-project entry-derived class facts from a replication subscription's
 * already-materialized snapshot. This avoids a second IndexedDB getAll() and
 * unchanged trial/class reads for every score or check-in write.
 */
export function refreshAtShowClassListEntries(
  groups: AtShowClassGroup[],
  allEntries: ReplicatedEntry[],
  showId: string
): AtShowClassGroup[] {
  const entriesByClass = groupEntriesByClass(allEntries.filter(entry => entry.showId === showId));

  return groups.map(group => {
    const nextUpByClassId = new Map<string, AtShowNextUpPreview>();
    const classes = group.classes.map(classEntry => {
      const entries = entriesByClass.get(classEntry.id) ?? [];
      nextUpByClassId.set(classEntry.id, buildNextUpPreview(entries));
      const counts = countEntryAccounting(entries);
      return {
        ...classEntry,
        entry_count: counts.expected,
        completed_count: counts.accounted,
      };
    });
    return { ...group, classes, nextUpByClassId, entriesByClassId: entriesByClass };
  });
}

/**
 * Persisted proof that the locally empty trial/class scopes are complete.
 * Row counts alone are insufficient because a cold or evicted replica is also
 * empty; expectedRemoteRows is server-derived and survives app restarts.
 */
export async function isAtShowClassDataHydrated(
  showId: string,
  groups: readonly { trial: { id: string }; classes: readonly unknown[] }[]
): Promise<boolean> {
  const trialsMeta = (await replicatedTrialsTable.getSyncMetadata(showId)) as SyncMetadata | null;
  if (
    trialsMeta?.expectedRemoteRows === undefined ||
    groups.length < trialsMeta.expectedRemoteRows
  ) {
    return false;
  }

  const classHydration = await Promise.all(
    groups.map(async group => {
      const metadata = (await replicatedClassesTable.getSyncMetadata(
        group.trial.id
      )) as SyncMetadata | null;
      return (
        metadata?.expectedRemoteRows !== undefined &&
        group.classes.length >= metadata.expectedRemoteRows
      );
    })
  );
  return classHydration.every(Boolean);
}

/**
 * Are this show's trials and each trial's classes on this device? The trial and
 * class half of the show-is-fully-here marker (see `atShowOnDevice.ts`).
 *
 * Coverage is counted from server-backed rows, never array lengths (MYK9-1560):
 * a queued local delete still counts (the server has the row until it uploads)
 * and a local-only create never stands in for a missing server row.
 */
export async function isAtShowStructureOnDevice(showId: string): Promise<boolean> {
  const { trials, classes } = await gatherShowStructureScopes(showId);
  return trials.hydrated && classes.hydrated;
}

/**
 * Has this show's entry scope ever completed a sync on this device?
 *
 * MYK9-637: `entries` replicates PER SHOW, and the app-wide
 * ReplicationSyncProvider runs with an empty scope -- which
 * `ReplicatedEntriesTable.sync('')` treats as a documented no-op. So a cold
 * `/at-show/:showId` had a genuinely empty entries store and every class row
 * read `0 / 0` forever. An empty read is therefore only meaningful once the
 * show scope has synced; `totalRows` is dropped entirely for a scope that has
 * never synced (see `projectScopedMetadata`), which makes it the discriminator.
 * Row counts alone cannot serve: a real 0-entry class is also empty.
 */
export async function areAtShowEntryCountsKnown(showId: string): Promise<boolean> {
  return hasShowEntriesSynced(showId, replicatedEntriesTable);
}

/**
 * Fetch a show's trials and their classes (as ringside `ClassEntry`s), sorted
 * by class order within each trial.
 *
 * Entry counts come from a SINGLE `getEntriesByShow` scan grouped locally by
 * class — not a per-class fetch — so a show with many classes doesn't trigger
 * one full-table scan per class (matters on show-day / offline IndexedDB).
 */
export async function fetchAtShowClassList(showId: string): Promise<AtShowClassGroup[]> {
  const [trials, allEntries] = await Promise.all([
    replicatedTrialsTable.getTrialsByShow(showId),
    replicatedEntriesTable.getEntriesByShow(showId),
  ]);

  const entriesByClass = groupEntriesByClass(allEntries);

  return Promise.all(
    trials.map(async trial => {
      const classes = await replicatedClassesTable.getClassesByTrial(trial.id);
      const favoriteClassIds = getFavoriteClassIdsForTrial(showId, trial.id);
      const nextUpByClassId = new Map<string, AtShowNextUpPreview>();
      const classEntries = classes.map(cls => {
        // Same grouped-entries pass that feeds the counts — no extra fetch, so
        // the preview stays offline-first and costs nothing on show day.
        const classEntriesForClass = entriesByClass.get(cls.id) ?? [];
        nextUpByClassId.set(cls.id, buildNextUpPreview(classEntriesForClass));
        return toClassEntry(cls, classEntriesForClass, favoriteClassIds);
      });
      classEntries.sort((a, b) => a.class_order - b.class_order);
      const handSetClassIds = new Set(
        classes.filter(cls => cls.statusSource === 'manual').map(cls => cls.id)
      );
      return {
        trial,
        classes: classEntries,
        nextUpByClassId,
        entriesByClassId: entriesByClass,
        handSetClassIds,
      };
    })
  );
}
