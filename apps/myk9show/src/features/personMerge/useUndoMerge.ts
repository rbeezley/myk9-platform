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

interface RawUndoResult extends Omit<UndoMergeResult, 'leftInPlace' | 'addedSince'> {
  leftInPlace?: Array<Omit<LeftInPlace, 'rowId'> & { row_id?: RowId | null }>;
  addedSince?: Array<{
    table: string;
    column: string;
    row_id?: RowId | null;
    label?: string | null;
    created_at: string;
  }>;
}

/** The database answers in snake_case inside the lists; the screen reads camelCase. */
export function toUndoMergeResult(raw: RawUndoResult): UndoMergeResult {
  return {
    ...raw,
    leftInPlace: (raw.leftInPlace ?? []).map(({ row_id, ...item }) => ({
      ...item,
      rowId: row_id ?? null,
    })),
    addedSince: (raw.addedSince ?? []).map(item => ({
      table: item.table,
      column: item.column,
      rowId: item.row_id ?? null,
      label: item.label ?? null,
      createdAt: item.created_at,
    })),
  };
}

export function useUndoMerge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { mergeId: string; reason: string }): Promise<UndoMergeResult> => {
      const { data, error } = await supabase.functions.invoke('admin-merge-people', {
        body: { action: 'undo', ...input },
      });
      if (error) throw await edgeError(error, 'The undo did not run. Nothing was changed.');
      return toUndoMergeResult(data as RawUndoResult);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}
