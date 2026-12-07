/**
 * MYK9-2866: the local-only write that saves a rule an online lookup found onto the class row.
 *
 * The rule is enrichment, not a server column, so this never queues a mutation and never marks
 * the row dirty. Dirty, version, sync status and conflict state are left exactly as they were,
 * so a pending edit keeps uploading and a clean row stays clean.
 */
import type { ReplicatedRow } from '@myk9/replication';
import type { ReplicatedClass } from './ReplicatedClassesTable';
import { isRuleCurrent, type TimeLimitRule } from './resolveClassTimeLimitRules';

/**
 * The row with `rule` saved, or null when there is nothing to write: no row, a rule that is not
 * for the class's CURRENT element and level (the class changed while the lookup was on the
 * wire), or a rule the row already holds.
 */
export function rowWithSavedRule(
  row: ReplicatedRow<ReplicatedClass> | undefined,
  rule: TimeLimitRule
): ReplicatedRow<ReplicatedClass> | null {
  if (!row || !isRuleCurrent(rule, row.data)) return null;
  if (JSON.stringify(row.data.timeLimitRule) === JSON.stringify(rule)) return null;
  const next: ReplicatedRow<ReplicatedClass> = {
    ...row,
    data: { ...row.data, timeLimitRule: rule },
  };
  // The base snapshot feeds the dirty-row merge; keep the rule off the diff so it is no edit.
  if (row.baseData) next.baseData = { ...row.baseData, timeLimitRule: rule };
  return next;
}
