import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { SportClassRuleRow } from '@/types/sport-template-types';
import type { ClassData } from '@/components/classes/types/classTypes';

/** Convert wizard ClassData to ReplicatedClass for offline-first storage. */
export function classDataToReplicatedClass(
  classData: ClassData,
  rule?: SportClassRuleRow
): ReplicatedClass {
  return {
    id: classData.id || crypto.randomUUID(),
    trialId: classData.trialId,
    name: classData.className || classData.trial || 'Class',
    // MYK9-3756: the device's own copy must match its rule before the first sync.
    level: classData.level || undefined,
    element: classData.element,
    section: classData.section,
    // MYK9-1931: only a fee chosen for this class; empty charges the show's fee.
    entryFee: classData.entryFee,
    maxEntries: classData.maxEntries ?? undefined,
    judgeName: classData.judge,
    // The person id behind `judge`. createWizardClasses writes the class-level
    // judge_assignments row from it; the local read shim (mapReplicatedClassToDbRow)
    // only synthesises an assignment when BOTH id and name are present (MYK9-479).
    judgeId: classData.judgeId,
    classOrder: classData.classOrder ? parseInt(classData.classOrder, 10) : undefined,
    classStatus: classData.status || 'Scheduled',
    startTime: classData.startTime,
    // Keep snake_case alias for backward compatibility.
    trial_id: classData.trialId,
    ...(rule && {
      timerMode: rule.timer_mode,
      hidesKnown: rule.hides_known,
      distractionCount: rule.distraction_count_min,
      areaCount: rule.area_count,
      // Only a FIXED rule pins a hide count. A hide_count_min/max band leaves it
      // judge-set, so it stays undefined here (hides_known records which case).
      hideCount: rule.hide_count_fixed ?? undefined,
      timeLimitSeconds: rule.max_time_seconds_fixed ?? undefined,
    }),
  };
}
