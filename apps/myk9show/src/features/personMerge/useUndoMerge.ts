/**
 * Undoing a merge (MYK9-2886). The merged record's page finds the merge that retired it, and
 * the edge function admin-merge-people undoes it after a fresh password (the Supabase client's
 * fetch answers the step-up refusal and replays the request). Undo works whether or not the
 * merge switch is on: a merge that went wrong must always be reversible.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryClient';
import { edgeError } from './useRunMerge';

export interface LiveMerge {
  id: string;
  keptPersonId: string;
  keptName: string;
  mergedAt: string;
  reason: string;
}

/** The merge that retired this record and has not been undone, if any (site admins only). */
export function useLiveMergeOf(mergedPersonId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.users.liveMerge(mergedPersonId),
    enabled,
    queryFn: async (): Promise<LiveMerge | null> => {
      const { data, error } = await supabase
        .from('person_merges')
        .select(
          'id, kept_person_id, merged_at, reason, kept:people!person_merges_kept_person_id_fkey(first_name, last_name)'
        )
        .eq('merged_person_id', mergedPersonId)
        .is('undone_at', null)
        .order('merged_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const kept = data.kept as { first_name: string | null; last_name: string | null } | null;
      return {
        id: data.id,
        keptPersonId: data.kept_person_id,
        keptName: [kept?.first_name, kept?.last_name].filter(Boolean).join(' ') || 'Unnamed',
        mergedAt: data.merged_at,
        reason: data.reason,
      };
    },
  });
}

/** A row's primary key, as the merge log keeps it (usually `{ id }`). */
export type RowId = Record<string, string | number | null>;

export interface LeftInPlace {
  table: string;
  column: string | null;
  action: string;
  note: string | null;
  rowId?: RowId | null;
  /** A recognizable name for the row (a dog's call name), when the table has one. */
  label?: string | null;
}

/** A row created for the kept record after the merge: undo cannot tell whose it is. */
export interface AddedSince {
  table: string;
  column: string;
  rowId: RowId | null;
  label: string | null;
  createdAt: string;
}

export interface UndoMergeResult {
  mergeId: string;
  mergedPersonId: string;
  restored: number;
  leftInPlace: LeftInPlace[];
  addedSince: AddedSince[];
  signInRestored: boolean;
}

type RawRow = {
  table: string;
  column: string | null;
  row_id?: RowId | null;
  label?: string | null;
};
interface RawLists {
  left_in_place?: Array<RawRow & { action: string; note: string | null }> | undefined;
  added_since?: Array<RawRow & { created_at: string }> | undefined;
}

/** The database answers in snake_case inside the lists; the screen reads camelCase. */
function toLists(raw: RawLists): Pick<UndoMergeResult, 'leftInPlace' | 'addedSince'> {
  return {
    leftInPlace: (raw.left_in_place ?? []).map(item => ({
      table: item.table,
      column: item.column,
      action: item.action,
      note: item.note,
      rowId: item.row_id ?? null,
      label: item.label ?? null,
    })),
    addedSince: (raw.added_since ?? []).map(item => ({
      table: item.table,
      column: item.column ?? '',
      rowId: item.row_id ?? null,
      label: item.label ?? null,
      createdAt: item.created_at,
    })),
  };
}

/** What an undo left for the admin to check by hand, kept with the merge (person_merges.undo_report). */
export interface UndoReport {
  mergeId: string;
  keptName: string;
  undoneAt: string;
  leftInPlace: LeftInPlace[];
  addedSince: AddedSince[];
}

/** How long the person page keeps showing an undo's report. */
const REPORT_DAYS = 30;

/**
 * The latest undo of a merge that retired this record, within the last 30 days, when it left
 * something to check by hand (site admins only). Read from the database, so a refresh or a
 * later visit shows it again.
 */
export function useUndoReportOf(personId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.users.undoReport(personId),
    enabled,
    queryFn: async (): Promise<UndoReport | null> => {
      const since = new Date(Date.now() - REPORT_DAYS * 86_400_000).toISOString();
      const { data, error } = await supabase
        .from('person_merges')
        .select(
          'id, undone_at, undo_report, kept:people!person_merges_kept_person_id_fkey(first_name, last_name)'
        )
        .eq('merged_person_id', personId)
        .gte('undone_at', since)
        .order('undone_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data?.undone_at || !data.undo_report) return null;
      const lists = toLists(data.undo_report as RawLists);
      if (lists.leftInPlace.length + lists.addedSince.length === 0) return null;
      const kept = data.kept as { first_name: string | null; last_name: string | null } | null;
      return {
        mergeId: data.id,
        keptName: [kept?.first_name, kept?.last_name].filter(Boolean).join(' ') || 'Unnamed',
        undoneAt: data.undone_at,
        ...lists,
      };
    },
  });
}

export function useUndoMerge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { mergeId: string; reason: string }): Promise<UndoMergeResult> => {
      const { data, error } = await supabase.functions.invoke('admin-merge-people', {
        body: { action: 'undo', ...input },
      });
      if (error) throw await edgeError(error, 'The undo did not run. Nothing was changed.');
      const raw = data as Omit<UndoMergeResult, 'leftInPlace' | 'addedSince'> & {
        leftInPlace?: RawLists['left_in_place'];
        addedSince?: RawLists['added_since'];
      };
      return {
        ...raw,
        ...toLists({ left_in_place: raw.leftInPlace, added_since: raw.addedSince }),
      };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}
