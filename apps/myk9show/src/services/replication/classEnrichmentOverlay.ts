/**
 * MYK9-2907: the part of a looked-up class row that a deferred enrichment may write onto a row
 * the sync already applied. Only what the lookups answered: an absent answer never clears a
 * value the row already holds.
 */
import type { ReplicatedRow } from '@myk9/replication';
import { rowToClass, type EnrichedClassRow, type ReplicatedClass } from './replicatedClassRow';

export function enrichmentOverlay(
  current: ReplicatedClass,
  looked: ReplicatedClass,
  row: EnrichedClassRow,
  keepHideCounts: boolean
): Partial<ReplicatedClass> {
  const overlay: Partial<ReplicatedClass> = {};
  // `_judgeResolved` false means the lookup never answered, not "no judge" (MYK9-494).
  if (row._judgeResolved === true && looked.judgeId === current.judgeId) {
    overlay.judgeName = looked.judgeName;
    overlay.judgeFirstName = looked.judgeFirstName;
    overlay.judgeLastName = looked.judgeLastName;
    overlay.judgeResolved = true;
  }
  if (keepHideCounts && looked.hideCount !== undefined) overlay.hideCount = looked.hideCount;
  if (row._selfCheckinEnabled !== undefined) overlay.selfCheckinEnabled = row._selfCheckinEnabled;
  if (row._visibilityPreset !== undefined) overlay.visibilityPreset = row._visibilityPreset;
  if (row._timeLimitRule !== undefined) overlay.timeLimitRule = row._timeLimitRule;
  return overlay;
}

interface OverlayStore {
  get(key: unknown): Promise<unknown>;
  put?: ((value: ReplicatedRow<ReplicatedClass>) => Promise<unknown>) | undefined;
}

/**
 * Write each row's overlay onto the saved copy of that class. A row with an unsent edit or a
 * conflict, one that is gone, or one a later fetch has replaced is left alone. Local-only:
 * nothing is queued and no dirty state changes (the shape of `saveLocalTimeLimitRule`).
 * Returns whether anything was written.
 */
export async function writeEnrichmentOverlays(
  store: OverlayStore,
  tableName: string,
  enriched: EnrichedClassRow[],
  options: { isLatest: (id: string) => boolean; keepHideCounts: boolean }
): Promise<boolean> {
  let wrote = false;
  for (const row of enriched) {
    const id = String(row.id);
    if (!options.isLatest(id)) continue;
    const local = (await store.get([tableName, id])) as ReplicatedRow<ReplicatedClass> | undefined;
    if (!local || local.isDirty || local.conflict) continue;
    const looked = rowToClass(row);
    // Another tab may have saved a newer copy since this fetch: an answer for other inputs
    // (or another judge) is not this row's.
    if (!sameLookupInputs(local.data, looked)) continue;
    const overlay = enrichmentOverlay(local.data, looked, row, options.keepHideCounts);
    if (Object.keys(overlay).length === 0) continue;
    const next: ReplicatedRow<ReplicatedClass> = { ...local, data: { ...local.data, ...overlay } };
    if (local.baseData) next.baseData = { ...local.baseData, ...overlay };
    await store.put!(next);
    wrote = true;
  }
  return wrote;
}

/** The class columns the lookups are keyed on; a saved row that differs was edited since. */
const LOOKUP_INPUTS = [
  'trialId',
  'element',
  'level',
  'section',
  'timeLimitSeconds',
  'timeLimitArea2Seconds',
  'timeLimitArea3Seconds',
] as const;

function sameLookupInputs(saved: ReplicatedClass, looked: ReplicatedClass): boolean {
  return LOOKUP_INPUTS.every(key => saved[key] === looked[key]);
}
