/**
 * MYK9-3000: the guarded write that settles a class saved before its lookups finished.
 *
 * A cold device saves class rows raw (`enrichmentPending`) after one round trip and fills in the
 * judge, hide count, visibility and max-time rule afterward. Settling is one local-only write
 * per class and applies only while the saved row is still the one the lookups read: still
 * pending, no unsent edit, and the same lookup inputs. Anything else (a newer sync, a second
 * tab, an edit) leaves the class pending, and the next sync asks again.
 */
import type { ReplicatedRow } from '@myk9/replication';
import { rowToClass, type EnrichedClassRow, type ReplicatedClass } from './replicatedClassRow';

/** Shown in place of a scoresheet while its class's rules are still being looked up. */
export const RULES_PENDING_MESSAGE =
  'Getting this class’s rules and time limit… opening in a moment.';

/** Settle attempts that may end incomplete before the class takes what the lookups gave. */
export const SETTLE_ATTEMPT_CAP = 3;

/**
 * True once a class's server-derived values are known. Scoring and check-in read this before
 * trusting a class: pending is its own state, never "no rule" or "self check-in off".
 */
export function isClassEnrichmentReady(cls: Pick<ReplicatedClass, 'enrichmentPending'>): boolean {
  return cls.enrichmentPending !== true;
}

/** The inputs the lookups derive from; a class that changed any of them since is not settled. */
const LOOKUP_INPUTS = [
  'trialId',
  'element',
  'level',
  'section',
  'timeLimitSeconds',
  'timeLimitArea2Seconds',
  'timeLimitArea3Seconds',
] as const satisfies ReadonlyArray<keyof ReplicatedClass>;

function settledFields(
  fresh: ReplicatedClass,
  enriched: EnrichedClassRow,
  saved: ReplicatedClass
): Partial<ReplicatedClass> {
  return {
    judgeName: fresh.judgeName,
    judgeId: fresh.judgeId,
    judgeFirstName: fresh.judgeFirstName,
    judgeLastName: fresh.judgeLastName,
    judgeResolved: fresh.judgeResolved,
    hideCount: saved.hideCount ?? fresh.hideCount,
    selfCheckinEnabled: enriched._selfCheckinEnabled,
    visibilityPreset: enriched._visibilityPreset,
    timeLimitRule: enriched._timeLimitRule,
  };
}

function withoutPending(data: ReplicatedClass, patch: Partial<ReplicatedClass>): ReplicatedClass {
  const next: ReplicatedClass = { ...data, ...patch };
  delete next.enrichmentPending;
  return next;
}

/** The settled row, or null when there is nothing safe to write. */
export function rowWithSettledEnrichment(
  row: ReplicatedRow<ReplicatedClass> | undefined,
  enriched: EnrichedClassRow
): ReplicatedRow<ReplicatedClass> | null {
  // An unsent edit does not block it: every field written here is local-only and kept off the
  // diff (base moves with it), so a pending edit still uploads exactly as before.
  if (!row || row.data.enrichmentPending !== true) return null;
  const fresh = rowToClass(enriched);
  if (LOOKUP_INPUTS.some(key => row.data[key] !== fresh[key])) return null;
  const patch = settledFields(fresh, enriched, row.data);
  const next: ReplicatedRow<ReplicatedClass> = { ...row, data: withoutPending(row.data, patch) };
  // The base snapshot feeds the dirty-row merge; keep the settle off the diff so it is no edit.
  if (row.baseData) next.baseData = withoutPending(row.baseData, patch);
  return next;
}

/**
 * A raw pending row from a sync that decided "new" before another sync settled this class must
 * not undo the settle: the remote row with every enrichment value the device already has. Null
 * when the remote row is not such a row.
 */
export function keepSettledEnrichment(
  local: ReplicatedClass,
  remote: ReplicatedClass
): ReplicatedClass | null {
  if (remote.enrichmentPending !== true || local.enrichmentPending === true) return null;
  return {
    ...remote,
    enrichmentPending: undefined,
    judgeName: local.judgeName,
    judgeId: local.judgeId,
    judgeFirstName: local.judgeFirstName,
    judgeLastName: local.judgeLastName,
    judgeResolved: local.judgeResolved,
    hideCount: local.hideCount,
    selfCheckinEnabled: local.selfCheckinEnabled,
    visibilityPreset: local.visibilityPreset,
    timeLimitRule: local.timeLimitRule,
  };
}
