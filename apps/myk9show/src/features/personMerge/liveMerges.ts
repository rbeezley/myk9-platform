/**
 * Every merge that has not been undone, keyed by the record it retired (MYK9-3050), so the
 * admin people roster can say "Merged into X" on those rows instead of "Removed". Site admins
 * only; for anyone else the read comes back empty and the rows keep reading "Removed".
 */
import { supabase } from '@/lib/supabase';

export interface LiveMergeSummary {
  keptPersonId: string;
  keptName: string;
}

export function keptDisplayName(
  kept: { first_name: string | null; last_name: string | null } | null | undefined
): string {
  return [kept?.first_name, kept?.last_name].filter(Boolean).join(' ') || 'Unnamed';
}

/** PostgREST answers at most this many rows a request; the read pages past it. */
const PAGE = 1000;

export async function fetchLiveMergesByPerson(): Promise<Map<string, LiveMergeSummary>> {
  const byPerson = new Map<string, LiveMergeSummary>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('person_merges')
      .select(
        'merged_person_id, kept_person_id, kept:people!person_merges_kept_person_id_fkey(first_name, last_name)'
      )
      .is('undone_at', null)
      .order('merged_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    // The roster still lists everyone if this read fails; only the "Merged" wording is lost.
    if (error) return byPerson;
    for (const row of data ?? []) {
      if (byPerson.has(row.merged_person_id)) continue;
      const kept = row.kept as { first_name: string | null; last_name: string | null } | null;
      byPerson.set(row.merged_person_id, {
        keptPersonId: row.kept_person_id,
        keptName: keptDisplayName(kept),
      });
    }
    if ((data?.length ?? 0) < PAGE) return byPerson;
  }
}
