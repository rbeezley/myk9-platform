import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import {
  OWED_CLASS_FETCH_CHUNK,
  owedHideCountClassIds,
  settleHideCountsOwed,
} from './hideCountsOwed';
import { classReplicationSelect, type ClassRow } from './replicatedClassRow';

/** Owed classes in this scope that the incremental fetch did not already return (MYK9-1458). */
export async function fetchOwedClassRows(
  tableName: string,
  fetched: ClassRow[],
  scope: { value?: string | undefined }
): Promise<ClassRow[]> {
  const have = new Set(fetched.map(row => String(row.id)));
  const owed = owedHideCountClassIds(scope.value).filter(id => !have.has(id));
  const rows: ClassRow[] = [];
  // Chunked so a long owed list stays under URL and row caps; best-effort so a failed retry
  // never holds the sync it rides on. Its ids simply stay owed for the next one.
  for (let start = 0; start < owed.length; start += OWED_CLASS_FETCH_CHUNK) {
    const chunk = owed.slice(start, start + OWED_CLASS_FETCH_CHUNK);
    try {
      const { data, error } = await supabase
        .from('classes')
        .select(classReplicationSelect())
        .in('id', chunk);
      if (error) throw new Error(error.message);
      const fetched = (data ?? []) as unknown as ClassRow[];
      // A class the server no longer returns (deleted, or no longer visible) is owed nothing,
      // but only when this same read returned some row: that proves it can see this scope. An
      // entirely empty answer with no error is also what an expired token or an RLS miss
      // gives, so it settles nothing and its ids stay owed for the next sync.
      if (fetched.length > 0) {
        const returned = new Set(fetched.map(row => String(row.id)));
        settleHideCountsOwed(chunk.filter(id => !returned.has(id)));
      }
      rows.push(...fetched);
    } catch (error) {
      logger.warn(`[${tableName}] Owed hide-count retry skipped this sync`, 'replication', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return rows;
}
