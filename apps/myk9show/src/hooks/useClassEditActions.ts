import { queryClient } from '@/lib/queryClient';
import { classKeys } from '@/hooks/queries/useClassesDatabase';
import { upsertClassJudgeAssignment } from '@/services/database/judges';
import { refreshClassScopes } from '@/services/replication/refreshClassScopes';
import { logger } from '@/services/LoggingService';
import { useTrialStore } from '@/store/trialStore';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
import { useConnectionHint } from '@/hooks/useConnectionHint';
import type { ClassData } from '@/components/classes/types/classTypes';

interface UseClassEditActionsOptions {
  /** The show the class belongs to; the judge assignment is saved against it. */
  showId: string | undefined;
  updateClass: (id: string, data: Partial<ClassData>) => Promise<unknown>;
}

/**
 * The one save path for a class edited through `ClassEditPanel`, shared by Class Details and
 * the Setup row menu (MYK9-900). Delete is the shared `DeleteObjectDialog` (features/delete),
 * which owns the server call and the replica purge for every class surface.
 */
export function useClassEditActions({ showId, updateClass }: UseClassEditActionsOptions) {
  // `updateClass` writes straight to Supabase (no replicated path yet), so offline it says so
  // up front instead of failing after the fact with a generic error.
  const connectionHint = useConnectionHint();

  /**
   * `data` is the PATCH the edit panel returned, never the class snapshot merged with it (a
   * stale snapshot would write another user's concurrent change back). Resolves on
   * success; REJECTS on failure (offline or a failed write) so the edit panel stays open with
   * the user's edits and shows the reason.
   */
  const saveClass = async (
    classId: string,
    data: Partial<ClassData>,
    trialId: string | undefined,
    /**
     * The judge the class had when the editor opened. The judge assignment is written only when
     * the user actually changed it relative to this: an unknown or empty original judge (a read
     * that carries no assignments maps it to '') is NOT a removal, and writing '' through
     * `upsertClassJudgeAssignment` would delete the existing assignment.
     */
    originalJudgeId?: string | null
  ): Promise<void> => {
    if (connectionHint) {
      throw new Error(`Can't save this class: ${connectionHint.toLowerCase()}.`);
    }
    try {
      // Required preparation/enqueue must succeed before the independent class write.
      const judgeId = (data as Record<string, unknown>).judgeId as string | undefined;
      const judgeChanged =
        judgeId !== undefined && judgeId !== '' && judgeId !== (originalJudgeId ?? undefined);
      if (judgeChanged && showId) {
        // The form carries the picked judge's name; it goes onto the class row with the id.
        const judgeName = (data as Record<string, unknown>).judgeName as string | undefined;
        await upsertClassJudgeAssignment(
          showId,
          classId,
          judgeId,
          judgeName && !isUnsetJudgeName(judgeName) ? { name: judgeName } : undefined
        );
        try {
          // Refresh replication cache so updateClass's onSuccess invalidation refetches fresh judge data
          await refreshClassScopes([classId], trialId);
        } catch (judgeError) {
          logger.warn('Failed to refresh class cache after judge preparation', 'classes', {
            classId,
            error: judgeError instanceof Error ? judgeError.message : String(judgeError),
          });
          // Preparation succeeded; cache refresh is best-effort, like the later refresh.
        }
      }

      // Now update class — its onSuccess invalidation will refetch fresh judge data
      await updateClass(classId, data);

      // Setup's rows come from the replicated store, not React Query: refresh the replica from
      // the server write (best-effort; the write itself already succeeded), then the store.
      try {
        await refreshClassScopes([classId], trialId);
      } catch {
        // Offline sync failure is not a save failure; background sync will converge.
      }
      await useTrialStore.getState().loadTrialClasses();
      // Invalidate specific query keys for classes (safety net after fresh refetch)
      queryClient.invalidateQueries({ queryKey: classKeys.lists() });
      if (trialId) {
        queryClient.invalidateQueries({ queryKey: classKeys.byTrial(trialId) });
      }
      queryClient.invalidateQueries({ queryKey: classKeys.detail(classId) });
    } catch (error) {
      logger.error('Failed to update class', 'classes', { classId }, error as Error);
      throw error;
    }
  };

  return { saveClass };
}
