import { faultLimitFor } from '@myk9/scoring-ui';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { isTimedTrialType } from '@/features/placements/placementRule';
import { classScoringRules } from './classScoringRules';
import type { DeskTimeRule } from './paper-scoring-types';
import { scoresheetKeyForClass } from './types';

/**
 * The class's rules for a Qualified on the desk sheet (MYK9-3716, faults MYK9-3719). Timed is read from the trial type,
 * as the server reads it (private.trial_type_is_timed), and the limit from the same rules
 * the ringside sheet runs. No limit for multi-area classes: the desk form has one total-time
 * field, and the per-area limits do not compare against a total.
 */
export async function loadDeskTimeRule(cls: ReplicatedClass): Promise<DeskTimeRule> {
  const trial = cls.trialId ? await replicatedTrialsTable.getTrialById(cls.trialId) : null;
  const sheet = await scoresheetKeyForClass(cls.trialId, cls.name);
  const rules = classScoringRules(cls);
  return {
    required: isTimedTrialType(trial?.trialType),
    maxTimeSeconds: rules.areaCount > 1 ? undefined : rules.maxTimeSeconds,
    // The stored level decides; a class whose level names no limit is read from its name.
    faultLimit:
      faultLimitFor(sheet ?? undefined, cls.level) ?? faultLimitFor(sheet ?? undefined, cls.name),
  };
}
