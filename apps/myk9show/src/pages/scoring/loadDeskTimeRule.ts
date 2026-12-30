import { faultLimitFor, type ResolvedClassRules } from '@myk9/scoring-ui';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { isTimedTrialType } from '@/features/placements/placementRule';
import { classElementLevel } from './classElementLevel';
import { classScoringRules } from './classScoringRules';
import type { DeskTimeRule } from './paper-scoring-types';
import { scoresheetKeyForClass } from './types';

/** Every area's limit added together; undefined when any area has no limit. */
function allAreasSeconds(rules: ResolvedClassRules): number | undefined {
  const limits = rules.areaMaxTimeSeconds ?? [];
  if (limits.length === 0 || limits.some(limit => !limit)) return undefined;
  return limits.reduce((sum, limit) => sum + limit, 0);
}

/**
 * The class's rules for a Qualified on the desk sheet (MYK9-3716, faults MYK9-3719). Timed is read from the trial type,
 * as the server reads it (private.trial_type_is_timed), and the limit from the same rules
 * the ringside sheet runs. A multi-area class is limited to its area limits added together
 * (MYK9-3752): the desk form has one total-time field, and the server checks only area times,
 * which a paper save leaves blank unless a correction keeps them (MYK9-3789). One area over
 * with the total under cannot be seen from a total.
 */
export async function loadDeskTimeRule(cls: ReplicatedClass): Promise<DeskTimeRule> {
  const trial = cls.trialId ? await replicatedTrialsTable.getTrialById(cls.trialId) : null;
  const sheet = await scoresheetKeyForClass(cls.trialId, cls.name);
  const rules = classScoringRules(cls);
  return {
    required: isTimedTrialType(trial?.trialType),
    maxTimeSeconds: rules.areaCount > 1 ? allAreasSeconds(rules) : rules.maxTimeSeconds,
    // A one-area class can still hold times for areas it has dropped, and the server checks
    // them all. It checks nothing in an untimed class.
    areaLimitSeconds: isTimedTrialType(trial?.trialType)
      ? rules.storedAreaMaxTimeSeconds
      : undefined,
    // The same level the ringside sheet limits by.
    faultLimit: faultLimitFor(sheet ?? undefined, classElementLevel(cls).level),
  };
}
