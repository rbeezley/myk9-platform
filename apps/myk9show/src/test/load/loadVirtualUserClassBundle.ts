import { features } from '@/config/features';
import type { ReaderContext } from './loadVirtualUserContext';
import type { EnrichableClassRow } from './loadVirtualUserEnrichment';

/**
 * MYK9-3244: the harness twin of `services/replication/classBundle.ts`. On a device whose trials
 * and classes have never finished a download, the app's two unscoped passes meet and read through
 * `replication_class_bundle`: one call for both counts, one for both row sets plus the class
 * lookups, so the class enrichment makes no request of its own. Anything else (a failed call, a
 * too-large answer, an unknown version) and each table reads exactly as before.
 *
 * On with the app's flag, or when the run sets `VITE_CLASS_BUNDLE=true`: the same variable the
 * rehearsal builds the browsers' app with (its `class_bundle` input), so readers and browsers agree.
 * Restated, not imported, for the reason in `loadVirtualUserContext.ts`.
 */
export const loadClassBundleOn = (): boolean =>
  features.classBundle || process.env.VITE_CLASS_BUNDLE === 'true';

const BUNDLE_VERSION = 1;

interface BundleAnswer {
  bundle_version?: number;
  too_large?: boolean;
  counts?: { trials?: unknown; classes?: unknown };
  trials?: Array<{ updated_at?: string }>;
  classes?: Array<EnrichableClassRow & { updated_at?: string }>;
  lookups?: { trials?: Array<{ id: string; show_id?: string | null }> };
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

/**
 * The bundled download of both tables. True when it stood in for both passes; false when each
 * table must read for itself (the app's per-table fallback).
 */
export async function syncClassBundle(ctx: ReaderContext): Promise<boolean> {
  const counted = await callBundle(ctx, 'counts');
  const counts = counted?.counts;
  if (typeof counts?.trials !== 'number' || typeof counts.classes !== 'number') return false;
  const startedGeneration = ctx.enrichmentCache.startedGeneration;
  const answer = await callBundle(ctx, 'rows');
  if (!answer || !Array.isArray(answer.trials) || !Array.isArray(answer.classes)) return false;
  const remote = { trials: counts.trials, classes: counts.classes };
  for (const [table, rows] of [
    ['trials', answer.trials],
    ['classes', answer.classes],
  ] as const) {
    ctx.countGate(table).record(true, rows.length, remote[table]);
    ctx.advance(table, rows);
    ctx.tally(rows.length);
  }
  // The lookups came with the rows: the classes are enriched with no further request.
  ctx.enrichmentCache.learnTrials(answer.lookups?.trials ?? []);
  ctx.enrichmentCache.remember(answer.classes, startedGeneration);
  ctx.classBundle?.done();
  return true;
}
