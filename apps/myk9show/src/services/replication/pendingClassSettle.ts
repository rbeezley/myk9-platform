/**
 * MYK9-3000: look up and settle the classes a device holds raw (`enrichmentPending`).
 * Split from ReplicatedClassesSync.ts to keep it small; the sync supplies its own lookups and
 * transaction through `deps`.
 */
import { logger } from '@myk9/core';
import type { ReplicatedRow } from '@myk9/replication';
import { supabase } from '@/services/database/supabaseClient';
import { OWED_CLASS_FETCH_CHUNK, owedHideCountClassIds } from './hideCountsOwed';
import { rowWithSettledEnrichment, SETTLE_ATTEMPT_CAP } from './classEnrichmentSettle';
import {
  classReplicationSelect,
  type ClassRow,
  type EnrichedClassRow,
  type ReplicatedClass,
} from './replicatedClassRow';

/** A class row saved before its lookups: nothing derived is claimed, so nothing unknown reads as known. */
export function rawPendingClassRow(row: ClassRow): EnrichedClassRow {
  return {
    ...row,
    _judge: null,
    _judgeResolved: false,
    num_hides: null,
    _enrichmentPending: true,
  };
}

/** The slice of the replicated-rows store the settle write uses. */
interface SettleStore {
  get: (key: [string, string]) => Promise<unknown>;
  put?: ((row: ReplicatedRow<ReplicatedClass>) => Promise<unknown>) | undefined;
}

export interface SettleDeps {
  scopeId: string;
  /** Raw rows this sync already fetched, by class id. */
  deferred: ReadonlyMap<string, ClassRow>;
  tableName: string;
  /** Settle attempts that ended incomplete, by class id. */
  attempts: Map<string, number>;
  boundaryActive: () => boolean;
  /** A class that settled from a complete answer, so its owed hide count may be settled too. */
  onSettled: (id: string) => void;
  getAll: () => Promise<ReplicatedClass[]>;
  /** Runs the lookups; `complete` collects the classes every lookup answered whole. */
  enrich: (rows: ClassRow[], complete: Set<string>) => Promise<EnrichedClassRow[]>;
  /** Runs `run` in one readwrite transaction on the replicated-rows store. */
  transact: <T>(run: (store: SettleStore) => Promise<T>) => Promise<T>;
  notify: () => Promise<void>;
}

/** Class rows by id, best-effort: a failed read leaves those classes pending for the next sync. */
async function fetchClassRowsById(ids: string[], tableName: string): Promise<ClassRow[]> {
  const rows: ClassRow[] = [];
  for (let start = 0; start < ids.length; start += OWED_CLASS_FETCH_CHUNK) {
    try {
      const { data, error } = await supabase
        .from('classes')
        .select(classReplicationSelect())
        .in('id', ids.slice(start, start + OWED_CLASS_FETCH_CHUNK));
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as unknown as ClassRow[]));
    } catch (error) {
      logger.warn(`[${tableName}] Pending class read skipped this sync`, 'replication', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return rows;
}

/**
 * The pending marker lives in the replica, so a lookup that failed, or a tab closed mid-sync, is
 * retried on the next sync even though the class itself never changes.
 *
 * A class settles only from a complete answer. After `SETTLE_ATTEMPT_CAP` incomplete answers it
 * takes what the lookups gave, which is exactly what a failed lookup did before this change, so a
 * lookup that never succeeds cannot hold a class (and its scoresheet) forever. Never throws.
 */
export async function settlePendingClassRows(deps: SettleDeps): Promise<void> {
  const { scopeId, deferred, tableName, attempts } = deps;
  try {
    const pending = (await deps.getAll()).filter(
      cls => cls.enrichmentPending === true && (!scopeId || cls.trialId === scopeId)
    );
    if (pending.length === 0) return;
    const ids = pending.map(cls => String(cls.id));
    const missing = ids.filter(id => !deferred.has(id));
    const rows = [
      ...ids.flatMap(id => deferred.get(id) ?? []),
      ...(missing.length > 0 ? await fetchClassRowsById(missing, tableName) : []),
    ];
    if (rows.length === 0) return;
    const complete = new Set<string>();
    const enriched = await deps.enrich(rows, complete);
    const settleable = enriched.filter(row => {
      const id = String(row.id);
      if (complete.has(id)) return true;
      const count = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, count);
      return count >= SETTLE_ATTEMPT_CAP && !deps.boundaryActive();
    });
    if (settleable.length === 0) return;
    const written = await deps.transact(async store => {
      const done: string[] = [];
      for (const row of settleable) {
        const id = String(row.id);
        const saved = (await store.get([tableName, id])) as
          ReplicatedRow<ReplicatedClass> | undefined;
        const next = rowWithSettledEnrichment(saved, row);
        if (!next) continue;
        await store.put!(next);
        done.push(id);
      }
      return done;
    });
    if (written.length > 0) await deps.notify();
    for (const id of written) {
      attempts.delete(id);
      if (complete.has(id)) deps.onSettled(id);
    }
  } catch (error) {
    logger.warn(`[${tableName}] Pending class settle skipped`, 'replication', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Of `rows`, those with no usable saved enrichment on this device: no saved row, or a saved row
 * still pending. Everything else is enriched before it is written, as before. A class already
 * owed a hide-count lookup was enriched once (its row is saved), so it is retried inline with
 * that lookup, not treated as new. A device store that cannot be read takes the inline path.
 */
export async function splitColdClassRows(
  rows: ClassRow[],
  table: { getAll: () => Promise<ReplicatedClass[]>; getTableName: () => string }
): Promise<{ cold: ClassRow[]; ready: ClassRow[] }> {
  let saved: Map<string, ReplicatedClass>;
  try {
    saved = new Map((await table.getAll()).map(cls => [String(cls.id), cls]));
  } catch (error) {
    logger.warn(`[${table.getTableName()}] Saved class read skipped`, 'replication', {
      message: error instanceof Error ? error.message : String(error),
    });
    return { cold: [], ready: rows };
  }
  const owed = new Set(owedHideCountClassIds(undefined));
  const cold: ClassRow[] = [];
  const ready: ClassRow[] = [];
  for (const row of rows) {
    const local = saved.get(String(row.id));
    const isCold = local ? local.enrichmentPending === true : !owed.has(String(row.id));
    (isCold ? cold : ready).push(row);
  }
  return { cold, ready };
}
