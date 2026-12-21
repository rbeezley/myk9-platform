/**
 * Per-show cache for the four server-derived values a class row carries offline
 * (visibility cascade, hide count, max-time rule, judge name), MYK9-1360.
 *
 * Every classes delta used to re-run about eight lookups on every subscribed device, and every
 * score bumps `classes.updated_at` (`refresh_class_scoring_state`), so each score made each
 * device re-ask for values that change rarely during a show. Results are kept per show for
 * `CLASS_ENRICHMENT_TTL_MS`; a delta whose classes are all known and fresh makes no request.
 *
 * Invalidation: `invalidateClassEnrichment()` is called by a full sync, a role/account
 * boundary, a local write to the tables the values derive from (judge assignments, visibility
 * settings, a class's element/level/section) and clears everything. An account change also
 * misses on its own, because the key carries the signed-in account. Anything changed elsewhere
 * reaches the device when the TTL runs out.
 *
 * INTENT: a miss or a failed read never breaks class replication. A failed resolver is not
 * cached, so it is retried on the next delta, and the caller keeps the best-effort catch shape.
 */
import { logger } from '@myk9/core';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import type { ShareRead } from '@/services/database/_shared/shareInFlight';
import type { JudgeNameParts } from '@/services/database/_shared/judgeNamesByClass';
import type { Database } from '@/types/supabase';
import {
  resolveVisibilityForClassRows,
  type ResolvedClassVisibility,
} from './resolveClassVisibility';
import { resolveHideCountsForClassRows } from './resolveClassHideCounts';
import { resolveJudgeNamesForClassRows } from './resolveClassJudgeNames';
import {
  resolveTimeLimitRulesForClassRows,
  type TimeLimitRule,
} from './resolveClassTimeLimitRules';
import {
  readClassTrials,
  readTrialsByIds,
  distinctTrialIds,
  type ClassTrialRow,
} from './resolveClassTrials';
import type { ClassLookupRows } from './classLookupRows';

type ClassRow = Database['public']['Tables']['classes']['Row'];

/** How long a show's enrichment is trusted. A judge or visibility change lands within this. */
export const CLASS_ENRICHMENT_TTL_MS = 5 * 60 * 1000;

/** The four per-class maps `ReplicatedClassesTable` merges onto each synced row. */
export interface ClassEnrichment {
  visibility: Map<string, ResolvedClassVisibility>;
  hideCounts: Map<string, number>;
  timeLimitRules: Map<string, TimeLimitRule>;
  judges: Map<string, JudgeNameParts | null>;
}

interface CachedClass {
  /** What the values were resolved from; a class edited since is a miss. */
  signature: string;
  /** The judge assignments this class carried (`id:person:status`) when the values were read. */
  assignments: string[];
  visibility: ResolvedClassVisibility;
  hideCount: number | undefined;
  timeLimitRule: TimeLimitRule | undefined;
  judge: JudgeNameParts | null;
}

interface ShowEntry {
  userId: string;
  showId: string;
  storedAt: number;
  classes: Map<string, CachedClass>;
}

const entries = new Map<string, ShowEntry>();
/** A trial never changes show, so this survives until a full invalidation. */
const showByTrial = new Map<string, string | null>();
/** Bumped by every invalidation, so a read that started before it never writes back. */
let generation = 0;

/**
 * MYK9-2907: a cold, trial-scoped class sync learns its trial id before it fetches any class, so
 * its `trials` read starts beside the class fetch instead of after it. One entry per account and
 * trial; it expires quickly and every invalidation drops it, so it only ever answers the sync
 * that started it (or one a moment later).
 */
const PREFETCH_TTL_MS = 30 * 1000;
/** How long a trial that returned no classes is left out of the prefetch. */
const EMPTY_TRIAL_SKIP_MS = CLASS_ENRICHMENT_TTL_MS;
const emptyTrialUntil = new Map<string, number>();
const prefetched = new Map<string, { at: number; promise: Promise<ClassTrialRow[] | undefined> }>();

/** Assignment id to the `updated_at` this device last invalidated for (MYK9-3035). */
const seenAssignments = new Map<string, string>();

const entryKey = (userId: string, showId: string): string => `${userId}:${showId}`;
const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/**
 * The judge assignments embedded in the class row. A removed assignment is hard-deleted and never
 * appears in the assignments delta, so the class row that reaches the device is the only sign of
 * it (MYK9-3035): a class whose judge changed or went away is a miss.
 */
function assignmentIdentity(row: ClassRow): string[] {
  const embedded = (row as { judge_assignments?: unknown }).judge_assignments;
  if (!Array.isArray(embedded)) return [];
  return embedded.map(a => `${a?.id ?? ''}:${a?.person_id ?? ''}:${a?.status ?? ''}`).sort();
}

/** The class-row columns the cached values derive from (rule lookup keys and time limits). */
const signatureOf = (row: ClassRow): string =>
  JSON.stringify([
    assignmentIdentity(row),
    row.trial_id,
    row.element,
    row.level,
    row.section,
    row.time_limit_seconds,
    row.time_limit_area2_seconds,
    row.time_limit_area3_seconds,
  ]);

/**
 * MYK9-3244: the account and generation a read starts under. Bundle lookups apply only while
 * `enrichmentUnchangedSince` holds: never across an account change or an invalidation.
 */
export const enrichmentReadStart = () => ({
  userId: readPersistedAuthUserId() ?? 'anon',
  generation,
});

export const enrichmentUnchangedSince = (start: ReturnType<typeof enrichmentReadStart>): boolean =>
  start.generation === generation && start.userId === (readPersistedAuthUserId() ?? 'anon');

/** Drop one show's cached enrichment, or everything when no show is named. */
export function invalidateClassEnrichment(showId?: string): void {
  generation += 1;
  if (showId === undefined) {
    entries.clear();
    showByTrial.clear();
    seenAssignments.clear();
    return;
  }
  for (const [key, entry] of entries) {
    if (entry.showId === showId) entries.delete(key);
  }
}

/**
 * How recent an entry must be for a forced full sync to reuse it (MYK9-3234). MYK9-3275: one
 * minute, not 15 s, because a cold start's passes are not all within seconds: My Entries saves
 * each entered show (one full pass per trial) 10-30 s after the startup pass looked the same
 * classes up, and at 15 s every show looked them all up again (about 8 requests a show). A minute
 * is still far inside the 5-minute TTL an incremental pass already trusts.
 */
export const FULL_SYNC_REUSE_MS = 60_000;

/**
 * A forced full sync re-derives its enrichment, but a cold device runs one forced pass per trial
 * within seconds of each other: each would wipe what the pass before it just looked up, and bump the
 * generation so a lookup still in flight is not remembered either. Drop everything only when some
 * entry is older than `maxAgeMs`; entries all newer than that were resolved moments ago and are
 * as current as a new lookup would be. A refresh the person asks for always looks everything up.
 */
export function invalidateStaleClassEnrichment(maxAgeMs: number = FULL_SYNC_REUSE_MS): void {
  const at = nowMs();
  for (const entry of entries.values()) {
    if (at - entry.storedAt >= maxAgeMs) {
      invalidateClassEnrichment();
      return;
    }
  }
}

/**
 * Start the `trials` read for a trial-scoped class sync before its class rows arrive. A no-op
 * when the show of this trial is already known (a warm device needs no read), a recent read is
 * in flight, or the trial answered with no classes a moment ago (`noteTrialHadNoClasses`), so
 * polling an empty trial adds almost no requests. The prefetch is deliberately not dropped by
 * `invalidateClassEnrichment`: a forced pass invalidates, and a sibling trial's pass must not
 * evict this trial's read in flight. It holds trial rows (show, registry) only, keyed by
 * account, and expires on its own. An aborted or failed read is not used: enrichment reads for
 * itself.
 */
export function prefetchClassTrials(trialId: string, signal?: AbortSignal): void {
  if (!trialId || showByTrial.has(trialId) || signal?.aborted) return;
  const userId = readPersistedAuthUserId() ?? 'anon';
  const key = entryKey(userId, trialId);
  const at = nowMs();
  const existing = prefetched.get(key);
  if (existing && at - existing.at < PREFETCH_TTL_MS) return;
  if ((emptyTrialUntil.get(key) ?? 0) > at) return;
  const promise = readTrialsByIds([trialId], signal);
  prefetched.set(key, { at, promise });
  // A failed or aborted read must not block a retry within the expiry.
  void promise.then(trials => {
    if (!trials && prefetched.get(key)?.promise === promise) prefetched.delete(key);
  });
}

/** Forget every prefetched trials read and empty-trial mark (tests; sign-out). */
export function clearClassTrialPrefetch(): void {
  prefetched.clear();
  emptyTrialUntil.clear();
}

/** A pass over this trial returned no class rows: skip its prefetch for a while. */
export function noteTrialHadNoClasses(trialId: string): void {
  if (!trialId) return;
  emptyTrialUntil.set(
    entryKey(readPersistedAuthUserId() ?? 'anon', trialId),
    nowMs() + EMPTY_TRIAL_SKIP_MS
  );
}

/** The prefetched `trials` rows for these class rows, or undefined when any is missing or failed. */
async function takePrefetchedTrials(
  rows: ReadonlyArray<{ trial_id?: string | null }>,
  userId: string
): Promise<ClassTrialRow[] | undefined> {
  const ids = distinctTrialIds(rows);
  if (ids.length === 0) return [];
  const at = nowMs();
  const reads: Promise<ClassTrialRow[] | undefined>[] = [];
  for (const id of ids) {
    const entry = prefetched.get(entryKey(userId, id));
    if (!entry || at - entry.at >= PREFETCH_TTL_MS) return undefined;
    reads.push(entry.promise);
  }
  const results = await Promise.all(reads);
  if (results.some(result => !result)) return undefined;
  const found = results.flat() as ClassTrialRow[];
  return ids.every(id => found.some(trial => trial.id === id)) ? found : undefined;
}

/** The trials for these rows: the prefetched read when it covers them, otherwise a fresh one. */
async function trialsFor(
  rows: ReadonlyArray<{ trial_id?: string | null }>,
  userId: string
): Promise<ClassTrialRow[] | undefined> {
  return (await takePrefetchedTrials(rows, userId)) ?? readClassTrials(rows);
}

/**
 * A remote change to judge assignments reached this device: drop those shows (all of them when
 * a row names no show), so the next classes delta asks for the new judge names. The safety
 * overlap re-returns the newest assignment on every pass, so a row this device already
 * invalidated for at the same `updated_at` is skipped (MYK9-3035); without that every show
 * with a judge was re-enriched on every poll. A judge removed from a class never appears in
 * the delta; the embedded assignment identity in the class signature catches that.
 */
export function invalidateClassEnrichmentForAssignments(
  rows: ReadonlyArray<{
    id?: string | null;
    updated_at?: string | null;
    showId?: string | null | undefined;
    personId?: string | null | undefined;
    status?: string | null | undefined;
  }>
): void {
  // MYK9-3232: a cold pass reads every assignment for the first time. One a cached class already
  // carries, for the same person and status, changed nothing the cached judge names came from.
  const carried = new Set<string>();
  for (const entry of entries.values()) {
    for (const cached of entry.classes.values()) cached.assignments.forEach(a => carried.add(a));
  }
  const changed = rows.filter(row => {
    if (!row.id || !row.updated_at) return true;
    if (seenAssignments.get(row.id) === row.updated_at) return false;
    seenAssignments.set(row.id, row.updated_at);
    return !(row.personId && row.status && carried.has(`${row.id}:${row.personId}:${row.status}`));
  });
  if (changed.length === 0) return;
  const showIds = changed.map(row => row.showId);
  if (showIds.some(showId => !showId)) {
    // A row with no show drops every show, but keeps the assignments already seen: clearing
    // them would make the next overlap repeat look new and drop everything every poll.
    const seen = new Map(seenAssignments);
    invalidateClassEnrichment();
    seen.forEach((updatedAt, id) => seenAssignments.set(id, updatedAt));
  } else new Set(showIds).forEach(showId => invalidateClassEnrichment(showId as string));
}

/** Class fields whose change alters an enrichment input; a status or score edit is not one. */
const ENRICHMENT_INPUT_FIELDS = [
  'trialId',
  'element',
  'level',
  'section',
  'visibilityPreset',
  'selfCheckinEnabled',
  'timeLimitRule',
] as const;

/** True when a local class write changes something the cached values derive from. */
export function affectsClassEnrichment(updates: object): boolean {
  return ENRICHMENT_INPUT_FIELDS.some(field => field in updates);
}

export interface ClassEnrichmentDeps {
  shareRead: ShareRead;
  /** The max-time rules already on this device, used when the live lookup fails. */
  localTimeLimitRules: (ids: string[]) => Promise<Map<string, TimeLimitRule>>;
  tableName: string;
}

/**
 * MYK9-1451: thrown when the hide-count lookup (official RPC, public rules, or the trials read
 * under them) failed. An empty answer from a failed lookup is indistinguishable from "this class
 * has no count", so the caller must keep the counts it already saved instead of taking this one.
 */
export class HideCountLookupFailedError extends Error {
  /** Everything else that did resolve, so a caller that must still produce rows can use it. */
  readonly enrichment: ClassEnrichment;
  constructor(enrichment: ClassEnrichment) {
    super('Hide-count lookup failed; saved counts are kept and the lookup is retried.');
    this.name = 'HideCountLookupFailedError';
    this.enrichment = enrichment;
  }
}

interface ResolveOutcome {
  enrichment: ClassEnrichment;
  /** True when the hide-count lookup failed in any part (RPC, rules, trials). */
  hideCountsFailed: boolean;
  /** False when any lookup threw, so its (partial) answer must not be cached. */
  clean: boolean;
}

async function runResolvers(
  rows: ClassRow[],
  trials: ClassTrialRow[] | undefined,
  deps: ClassEnrichmentDeps,
  lookups?: ClassLookupRows
): Promise<ResolveOutcome> {
  let clean = true;
  let hideCountsFailed = false;
  const markHideCountsFailed = () => {
    clean = false;
    hideCountsFailed = true;
  };
  // A resolver that logs and skips a failed read still answers; that answer is partial.
  const markUnclean = () => {
    clean = false;
  };
  const failed =
    <T>(message: string, fallback: T) =>
    () => {
      clean = false;
      logger.warn(`[${deps.tableName}] ${message}`, 'replication');
      return fallback;
    };
  const [visibility, hideCounts, timeLimitRules, judges] = await Promise.all([
    // Best-effort: failure must not break class replication.
    resolveVisibilityForClassRows(rows, trials, lookups).catch(
      failed(
        'Visibility resolve failed; popover values may be stale',
        new Map<string, ResolvedClassVisibility>()
      )
    ),
    // Public fixed totals come from registry rules; protected judge-set totals only from the
    // show-scoped official RPC. Both are merged so the caller keeps the count it may see.
    resolveHideCountsForClassRows(
      rows,
      deps.shareRead,
      trials,
      markHideCountsFailed,
      lookups
    ).catch(() => {
      markHideCountsFailed();
      logger.warn(
        `[${deps.tableName}] Hide-count resolve failed; saved counts are kept and retried next sync`,
        'replication'
      );
      return new Map<string, number>();
    }),
    // MYK9-1086: a failed lookup must not read as "no rule", so carry the rule already on this
    // device into the synced row.
    (async () => {
      const rules = await resolveTimeLimitRulesForClassRows(rows, trials, true, lookups).catch(
        () => null
      );
      if (rules) return rules;
      clean = false;
      return deps.localTimeLimitRules(rows.map(row => String(row.id)));
    })(),
    // MYK9-494: names come from get_show_judges, never a `people` embed.
    resolveJudgeNamesForClassRows(rows, deps.shareRead, trials, markUnclean, lookups).catch(
      failed(
        'Judge-name resolve failed; cached names are retained',
        new Map<string, JudgeNameParts | null>()
      )
    ),
  ]);
  return {
    enrichment: { visibility, hideCounts, timeLimitRules, judges },
    clean,
    hideCountsFailed,
  };
}

function isFresh(entry: ShowEntry | undefined, userId: string, at: number): entry is ShowEntry {
  return !!entry && entry.userId === userId && at - entry.storedAt < CLASS_ENRICHMENT_TTL_MS;
}

/** Remember what was just resolved, per show, for the classes a later delta will repeat. */
function remember(
  rows: ClassRow[],
  { enrichment }: ResolveOutcome,
  userId: string,
  startedGeneration: number
): void {
  // Another account signed in, or an invalidation landed, while the lookups were on the wire.
  if (generation !== startedGeneration || (readPersistedAuthUserId() ?? 'anon') !== userId) return;
  const at = nowMs();
  for (const [key, entry] of entries) {
    if (entry.userId !== userId) entries.delete(key);
  }
  for (const row of rows) {
    const showId = row.trial_id ? showByTrial.get(row.trial_id) : undefined;
    const id = String(row.id);
    // `has` vs `get`: an absent judge or visibility means the lookup never answered for this
    // class, which must be asked again rather than remembered as "no judge".
    if (!showId || !enrichment.judges.has(id) || !enrichment.visibility.has(id)) continue;
    const key = entryKey(userId, showId);
    let entry = entries.get(key);
    if (!isFresh(entry, userId, at)) {
      entry = { userId, showId, storedAt: at, classes: new Map() };
      entries.set(key, entry);
    }
    entry.classes.set(id, {
      signature: signatureOf(row),
      assignments: assignmentIdentity(row),
      visibility: enrichment.visibility.get(id)!,
      hideCount: enrichment.hideCounts.get(id),
      timeLimitRule: enrichment.timeLimitRules.get(id),
      judge: enrichment.judges.get(id) ?? null,
    });
  }
}

/**
 * The enrichment for these class rows: cached values for classes of a fresh show entry, the
 * four lookups (one `trials` read, shared) for everything else. The trial-to-show map is itself
 * cached, so a delta of known classes issues no request at all.
 */
export async function resolveClassEnrichment(
  rows: ClassRow[],
  deps: ClassEnrichmentDeps,
  /** MYK9-3244: the class bundle's sources, read for these rows (a superset is fine). */
  lookups?: ClassLookupRows
): Promise<ClassEnrichment> {
  const userId = readPersistedAuthUserId() ?? 'anon';
  const startedGeneration = generation;
  // The bundle's trials are the caller's whole answer for these rows' trials: a trial missing
  // from them is hidden from this caller, not unknown, so it costs no `trials` read.
  let trials: ClassTrialRow[] | undefined = lookups?.trials;
  if (lookups) for (const trial of lookups.trials) showByTrial.set(trial.id, trial.show_id);
  if (!lookups && distinctTrialIds(rows).some(id => !showByTrial.has(id))) {
    trials = await trialsFor(rows, userId);
    // A failed read leaves each resolver to read `trials` itself, uncached, as before.
    if (!trials) {
      const outcome = await runResolvers(rows, undefined, deps);
      if (outcome.hideCountsFailed) throw new HideCountLookupFailedError(outcome.enrichment);
      return outcome.enrichment;
    }
    for (const trial of trials) showByTrial.set(trial.id, trial.show_id);
  }

  const at = nowMs();
  const result: ClassEnrichment = {
    visibility: new Map(),
    hideCounts: new Map(),
    timeLimitRules: new Map(),
    judges: new Map(),
  };
  const missed: ClassRow[] = [];
  for (const row of rows) {
    const showId = row.trial_id ? showByTrial.get(row.trial_id) : undefined;
    const entry = showId ? entries.get(entryKey(userId, showId)) : undefined;
    const id = String(row.id);
    const hit = isFresh(entry, userId, at) ? entry.classes.get(id) : undefined;
    if (!hit || hit.signature !== signatureOf(row)) {
      missed.push(row);
      continue;
    }
    result.visibility.set(id, hit.visibility);
    result.judges.set(id, hit.judge);
    if (hit.hideCount !== undefined) result.hideCounts.set(id, hit.hideCount);
    if (hit.timeLimitRule) result.timeLimitRules.set(id, hit.timeLimitRule);
  }
  if (missed.length === 0) return result;

  // The bundle's lookups cover every one of its rows, so they also answer any subset of them.
  const outcome = await runResolvers(
    missed,
    lookups || (trials && missed.length === rows.length) ? trials : await trialsFor(missed, userId),
    deps,
    lookups
  );
  if (outcome.clean) remember(missed, outcome, userId, startedGeneration);
  const fresh = outcome.enrichment;
  fresh.visibility.forEach((value, id) => result.visibility.set(id, value));
  fresh.hideCounts.forEach((value, id) => result.hideCounts.set(id, value));
  fresh.timeLimitRules.forEach((value, id) => result.timeLimitRules.set(id, value));
  fresh.judges.forEach((value, id) => result.judges.set(id, value));
  if (outcome.hideCountsFailed) throw new HideCountLookupFailedError(result);
  return result;
}
