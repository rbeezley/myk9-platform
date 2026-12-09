/**
 * Running a merge (MYK9-2885). The switch (platform_settings.person_merge_enabled) stays off
 * until undo and the late-write guard exist; the server refuses while it is off whatever this
 * reads. The edge function asks for a fresh password: the Supabase client's fetch answers
 * that refusal with the one step-up prompt and replays the request.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryClient';
import { isEdgeStepUpRefusal, stepUpRefusalError } from '@/features/step-up/edgeStepUpRefusal';

export function useMergeSwitch() {
  return useQuery({
    queryKey: queryKeys.users.mergeSwitch(),
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase
        .from('platform_settings')
        .select('person_merge_enabled')
        .eq('id', true)
        .maybeSingle();
      if (error) throw error;
      // Fail closed: anything but an explicit true reads as off.
      return data?.person_merge_enabled === true;
    },
    staleTime: 60_000,
  });
}

export interface RunMergeInput {
  keptPersonId: string;
  mergedPersonId: string;
  reason: string;
}

export interface RunMergeResult {
  mergeId: string;
  keptPersonId: string;
  emailed: number;
  emailFailed: string[];
}

/** The edge function's refusal text ({ error }), else the client error itself. */
export async function edgeError(
  error: unknown,
  fallback = 'The merge did not run. Nothing was changed.'
): Promise<Error> {
  if (await isEdgeStepUpRefusal(error)) return stepUpRefusalError();
  const context = (error as { context?: Response } | null)?.context;
  if (context && typeof context.clone === 'function') {
    try {
      const body = (await context.clone().json()) as { error?: unknown };
      if (body?.error === 'merge_switched_off') {
        return new Error('Merging is switched off. Nothing was changed.');
      }
      if (typeof body?.error === 'string' && body.error) return new Error(body.error);
    } catch {
      // Not JSON: fall through.
    }
  }
  return error instanceof Error ? error : new Error(fallback);
}

export function useRunMerge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RunMergeInput): Promise<RunMergeResult> => {
      const { data, error } = await supabase.functions.invoke('admin-merge-people', {
        body: input,
      });
      if (error) throw await edgeError(error);
      return data as RunMergeResult;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}
