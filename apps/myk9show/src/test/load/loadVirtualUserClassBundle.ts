import type { ReaderContext } from './loadVirtualUserContext';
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
 * On with the effective setting (`loadClassBundleOn`, `loadWorkloadVersion.ts`). Restated, not
 * imported, for the reason in `loadVirtualUserContext.ts`.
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

interface BundledRows {
  readonly answer: BundleAnswer & { trials: BundledRow[]; classes: EnrichableClassRow[] };
  /** The enrichment generation when the rows call began. */
  readonly startedGeneration: number;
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
  let counts: Promise<BundleAnswer | null> | undefined;
  let rows: Promise<BundledRows | null> | undefined;
  const readRows = async (): Promise<BundledRows | null> => {
    const startedGeneration = ctx.enrichmentCache.startedGeneration;
    const answer = await callBundle(ctx, 'rows');
    if (!answer || !Array.isArray(answer.trials) || !Array.isArray(answer.classes)) return null;
    return {
      answer: answer as BundledRows['answer'],
      startedGeneration,
    };
  };
  return {
    async count(table) {
      counts ??= callBundle(ctx, 'counts');
      const value = (await counts)?.counts?.[table];
      return typeof value === 'number' ? value : null;
    },
    async rows(table) {
      rows ??= readRows();
      return (await rows)?.answer[table] ?? null;
    },
    async enrich(classRows) {
      const bundled = await rows;
      const cache = ctx.enrichmentCache;
      if (bundled && bundled.startedGeneration === cache.startedGeneration) {
        // The lookups came with the rows: the classes are enriched with no further request.
        cache.learnTrials(bundled.answer.lookups?.trials ?? []);
        cache.remember(classRows, bundled.startedGeneration);
        return;
      }
      await enrichClassRows(ctx, classRows);
    },
  };
}
