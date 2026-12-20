import type { ReaderContext } from './loadVirtualUserContext';
import { createRendezvous } from '@/services/replication/classBundleRendezvous';
import { enrichClassRows, type EnrichableClassRow } from './loadVirtualUserEnrichment';

/**
 * MYK9-3244: the harness twin of `services/replication/classBundle.ts`. On a device whose trials
 * and classes have never finished a download, the app's two passes meet twice: once for both
 * counts (`replication_class_bundle` 'counts') and once for both row sets plus the class lookups
 * ('rows'). The two stages are independent, as in the app: a failed counts call leaves each table
 * to take its own count and still try the rows call; a failed or too-large rows call leaves each
 * table to read its own rows, with the counts it already has. Bundled class rows are enriched from
 * the lookups only if no invalidation happened while the rows call ran (the app's
 * `usableLookups`); otherwise they are enriched with the reader's own reads, as the app does.
 *
 * The passes meet through the app's own `classBundleRendezvous.ts` (no imports, so safe under
 * Node); only the calls are restated, for the reason in `loadVirtualUserContext.ts`. On with the
 * effective setting (`loadClassBundleOn`, `loadWorkloadVersion.ts`).
 */

const BUNDLE_VERSION = 1;

type BundledTable = 'trials' | 'classes';
type BundledRow = { updated_at?: string };

interface BundleAnswer {
  bundle_version?: number;
  too_large?: boolean;
  counts?: { trials?: unknown; classes?: unknown };
  trials?: BundledRow[];
  classes?: Array<EnrichableClassRow & BundledRow>;
  lookups?: { trials?: Array<{ id: string; show_id?: string | null }> };
}

/** One pass's meeting of the trials and classes downloads; each stage calls the RPC at most once. */
export interface ClassBundlePass {
  /** The server's count for `table` from the bundle, or null when the table must count itself. */
  count(table: BundledTable): Promise<number | null>;
  /** The table's rows from the bundle, or null when the table must read its own. */
  rows(table: BundledTable): Promise<BundledRow[] | null>;
  /** Enrich bundled class rows: from the lookups when still valid, else with the reader's reads. */
  enrich(rows: readonly EnrichableClassRow[]): Promise<void>;
}

async function callBundle(
  ctx: ReaderContext,
  mode: 'counts' | 'rows'
): Promise<BundleAnswer | null> {
  const out = await ctx.request(`trials+classes (class bundle ${mode})`, () =>
    ctx.client
      .rpc('replication_class_bundle', {
        p_mode: mode,
        // Staff load tests have no completed shows, so the past-show exclusions are empty.
        p_excluded_show_ids: [],
        p_excluded_trial_ids: [],
      })
      .abortSignal(ctx.signal)
  );
  const answer = (out.ok ? out.data : null) as BundleAnswer | null;
  if (!answer || answer.bundle_version !== BUNDLE_VERSION || answer.too_large) return null;
  return answer;
}

export function createClassBundlePass(ctx: ReaderContext): ClassBundlePass {
  // The app's own meeting code: each stage starts only when both passes arrive within
  // `BARRIER_MS`; a pass left alone, or a failed call, reads per table.
  const meetCounts = createRendezvous<undefined, number | null>(async () => {
    const answer = await callBundle(ctx, 'counts');
    const pick = (table: BundledTable) => {
      const value = answer?.counts?.[table];
      return typeof value === 'number' ? value : null;
    };
    return answer ? { trials: pick('trials'), classes: pick('classes') } : null;
  });
  const meetRows = createRendezvous<undefined, BundleAnswer>(async () => {
    const answer = await callBundle(ctx, 'rows');
    if (!answer || !Array.isArray(answer.trials) || !Array.isArray(answer.classes)) return null;
    return { trials: answer, classes: answer };
  });
  // The classes pass's generation when it reached the rows meeting (the app's `readStart`).
  let classesReadStart: number | undefined;
  let classesAnswer: BundleAnswer | null = null;
  return {
    count: table => meetCounts('pass', table, undefined, ctx.signal).then(value => value ?? null),
    async rows(table) {
      if (table === 'classes') classesReadStart = ctx.enrichmentCache.startedGeneration;
      const answer = await meetRows('pass', table, undefined, ctx.signal);
      if (table === 'classes') classesAnswer = answer;
      return (answer?.[table] as BundledRow[] | undefined) ?? null;
    },
    async enrich(classRows) {
      const cache = ctx.enrichmentCache;
      if (classesAnswer && classesReadStart === cache.startedGeneration) {
        // The lookups came with the rows: the classes are enriched with no further request.
        cache.learnTrials(classesAnswer.lookups?.trials ?? []);
        cache.remember(classRows, classesReadStart);
        return;
      }
      await enrichClassRows(ctx, classRows);
    },
  };
}
