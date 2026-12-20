/**
 * MYK9-3244: one read for the unscoped trials and classes passes (counts, then rows plus
 * the class lookups), behind `features.classBundle`.
 *
 * Each table's pass keeps its own engine order: it asks for its count where it always does, and
 * for its rows only inside `fetchRemoteRows`, after the engine captured its guards. The two
 * passes meet here; when both arrive within `BARRIER_MS` one RPC answers both. A pass whose
 * partner does not come, a failed, refused or too-large answer, or an unknown bundle version
 * answers `null`, and the caller reads per table exactly as before.
 */
import { logger } from '@myk9/core';
import { features } from '@/config/features';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import { supabase } from './supabaseBackground';
import type { ClassLookupRows } from './classLookupRows';
import { enrichmentReadStart, enrichmentUnchangedSince } from './classEnrichmentCache';

type EnrichmentReadStart = ReturnType<typeof enrichmentReadStart>;

type Side = 'trials' | 'classes';
const BARRIER_MS = 1_500;
const BUNDLE_VERSION = 1;

interface Meeting<A, R> {
  key: string;
  args: Partial<Record<Side, A>>;
  resolvers: Partial<Record<Side, (result: R | null) => void>>;
  timer: ReturnType<typeof setTimeout>;
}

function createRendezvous<A, R>(run: (args: Record<Side, A>) => Promise<Record<Side, R> | null>) {
  let open: Meeting<A, R> | null = null;
  const release = (meeting: Meeting<A, R>) => {
    clearTimeout(meeting.timer);
    if (open === meeting) open = null;
    for (const resolve of Object.values(meeting.resolvers)) resolve?.(null);
  };
  return (key: string, side: Side, arg: A, signal?: AbortSignal): Promise<R | null> =>
    new Promise(resolve => {
      if (signal?.aborted) return resolve(null);
      // A cancelled pass answers null at once (its read then aborts like every other read) and never
      // takes the bundle's answer later; its partner keeps the meeting it is already in. A pass
      // still waiting alone closes the meeting it opened.
      signal?.addEventListener(
        'abort',
        () => {
          if (open?.resolvers[side] === resolve && Object.keys(open.resolvers).length === 1) {
            clearTimeout(open.timer);
            open = null;
          }
          resolve(null);
        },
        { once: true }
      );
      const meeting = open;
      if (meeting && meeting.key === key && !meeting.resolvers[side]) {
        clearTimeout(meeting.timer);
        open = null;
        meeting.args[side] = arg;
        meeting.resolvers[side] = resolve;
        run(meeting.args as Record<Side, A>).then(
          result => {
            meeting.resolvers.trials?.(result ? result.trials : null);
            meeting.resolvers.classes?.(result ? result.classes : null);
          },
          () => {
            meeting.resolvers.trials?.(null);
            meeting.resolvers.classes?.(null);
          }
        );
        return;
      }
      if (meeting) release(meeting);
      const next: Meeting<A, R> = {
        key,
        args: { [side]: arg },
        resolvers: { [side]: resolve },
        timer: setTimeout(() => release(next), BARRIER_MS),
      };
      open = next;
    });
}

/**
 * On with the flag, or in a build made with `VITE_CLASS_BUNDLE=true`: the load rehearsals build
 * the app that way (their `class_bundle` input) to measure the bundle while production stays off.
 */
export const classBundleOn = (): boolean =>
  features.classBundle || import.meta.env?.VITE_CLASS_BUNDLE === 'true';

const accountKey = (): string => readPersistedAuthUserId() ?? 'anon';
const list = (ids: ReadonlySet<string> | undefined): string[] => [...(ids ?? [])].sort();

interface BundleAnswer {
  bundle_version?: number;
  too_large?: boolean;
  counts?: { trials: number; classes: number };
  trials?: unknown[];
  classes?: unknown[];
  lookups?: ClassLookupRows;
}

async function callBundle(params: Record<string, unknown>): Promise<BundleAnswer | null> {
  const { data, error } = await supabase.rpc('replication_class_bundle' as never, params as never);
  if (error) {
    logger.warn('[classBundle] bundle unavailable; reading per table', 'replication', {
      message: error.message,
    });
    return null;
  }
  const answer = data as BundleAnswer | null;
  if (!answer || answer.bundle_version !== BUNDLE_VERSION || answer.too_large) return null;
  return answer;
}

const countsMeeting = createRendezvous<ReadonlySet<string> | undefined, number>(async args => {
  const answer = await callBundle({
    p_mode: 'counts',
    p_excluded_show_ids: list(args.trials),
    p_excluded_trial_ids: list(args.classes),
  });
  const counts = answer?.counts;
  if (!counts || typeof counts.trials !== 'number' || typeof counts.classes !== 'number') {
    return null;
  }
  return { trials: counts.trials, classes: counts.classes };
});

export interface BundledClassRows {
  rows: unknown[];
  lookups: ClassLookupRows | undefined;
}

const rowsMeeting = createRendezvous<ReadonlySet<string> | undefined, BundledClassRows>(
  async args => {
    const answer = await callBundle({
      p_mode: 'rows',
      p_excluded_show_ids: list(args.trials),
      p_excluded_trial_ids: list(args.classes),
    });
    if (!answer || !Array.isArray(answer.trials) || !Array.isArray(answer.classes)) return null;
    return {
      trials: { rows: answer.trials, lookups: undefined },
      classes: { rows: answer.classes, lookups: answer.lookups },
    };
  }
);

interface ColdScopeTable {
  getSyncMetadata(scopeValue?: string): Promise<{ lastFullSyncAt?: number } | null>;
}

/**
 * The count for one side of an unscoped pass on a replica that has never finished a full sync,
 * answered together with the other side's; `null` means count per table as before (flag off, a
 * scoped pass, a warm replica, no partner, or any failure). `excluded` is the side's past-show
 * exclusion (show ids for trials, trial ids for classes), as its own count would apply it.
 */
export async function bundledColdCount(
  side: Side,
  table: ColdScopeTable,
  count: { scope: { value?: string | undefined }; signal?: AbortSignal | undefined },
  excluded: ReadonlySet<string> | undefined
): Promise<number | null> {
  if (!classBundleOn() || count.scope.value) return null;
  if ((await table.getSyncMetadata(''))?.lastFullSyncAt) return null;
  return countsMeeting(`${accountKey()}:counts`, side, excluded, count.signal);
}

/**
 * The rows for one side of an unscoped full fetch (since 0) on a replica that has never finished a
 * full sync, read together with the other side's, inside `fetchRemoteRows` so each pass has
 * already captured its guards. A warm replica's full sync (self-healing, a refresh, a backfill)
 * never waits at the barrier. `null` means read per table as before.
 */
export async function bundledFullRows(
  side: Side,
  table: ColdScopeTable,
  fetch: {
    scope: { value?: string | undefined };
    forceFullSync: boolean;
    since: number;
    signal?: AbortSignal | undefined;
  },
  excluded: ReadonlySet<string> | undefined
): Promise<(BundledClassRows & { readStart: EnrichmentReadStart }) | null> {
  if (!classBundleOn() || fetch.scope.value || !fetch.forceFullSync || fetch.since > 0) return null;
  if ((await table.getSyncMetadata(''))?.lastFullSyncAt) return null;
  const readStart = enrichmentReadStart();
  const bundled = await rowsMeeting(`${accountKey()}:rows`, side, excluded, fetch.signal);
  return bundled && { ...bundled, readStart };
}

/**
 * The bundle's lookups when `ok` and nothing changed since they were read: the same account, and
 * no invalidation (a role boundary, a local write, a full refresh) in between. Otherwise the
 * enrichment reads its sources afresh, under whoever is signed in now.
 */
export function usableLookups(
  bundled: { lookups: ClassLookupRows | undefined; readStart: EnrichmentReadStart } | null,
  ok: boolean
): ClassLookupRows | undefined {
  return ok && bundled && enrichmentUnchangedSince(bundled.readStart) ? bundled.lookups : undefined;
}
