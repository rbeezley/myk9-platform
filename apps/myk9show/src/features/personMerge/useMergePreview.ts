/**
 * Asks `person_merge_preview` (MYK9-2884), a site-admin-only RPC that writes nothing. An
 * online-only admin read, so a direct RPC is allowed; it is not replicated.
 */
import { useQuery } from '@tanstack/react-query';
import { withTimeout } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys } from '@/lib/queryClient';
import { parseMergePreview, type MergePreview } from './personMergePreview';

const FETCH_TIMEOUT_MS = 15_000;

async function fetchMergePreview(keptId: string, mergedId: string): Promise<MergePreview> {
  const { data, error } = await withTimeout(
    supabase.rpc('person_merge_preview', {
      p_kept_person_id: keptId,
      p_merged_person_id: mergedId,
    }),
    FETCH_TIMEOUT_MS,
    'person_merge_preview'
  );
  if (error) throw error;
  return parseMergePreview(data);
}

export function useMergePreview(keptId: string | null, mergedId: string | null) {
  return useQuery({
    queryKey: queryKeys.users.mergePreview(keptId ?? '', mergedId ?? ''),
    queryFn: () => fetchMergePreview(keptId as string, mergedId as string),
    enabled: Boolean(keptId && mergedId),
    // Always re-read: blocks such as money in flight change from minute to minute.
    staleTime: 0,
    retry: false,
  });
}
