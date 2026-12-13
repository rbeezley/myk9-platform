import type { ReaderContext } from './loadVirtualUserContext';
import type { EnrichmentKeyRow } from './loadVirtualUserEnrichmentCache';

/**
 * The reads `ReplicatedClassesTable.enrichClassRows` makes for every classes delta
 * that returns rows: visibility cascade, hide counts, max-time rules, judge names.
 * A class changing during a show (status, counts, a score recalculation) therefore
 * costs a device about a dozen requests, not one.
 *
 * Restated rather than imported for the reason in `loadVirtualUserContext.ts`; the
 * stage order, batch sizes (classes per visibility read, shows per batched RPC), filters and the stages that stop early on a failed read
 * mirror `resolveClass{Visibility,HideCounts,TimeLimitRules,JudgeNames}.ts`.
 * Every stage is best-effort in the application, so none of them fails the pass.
 */

export type EnrichableClassRow = EnrichmentKeyRow;

interface TrialRow {
  readonly id: string;
  readonly show_id?: string | null;
  readonly registry_id?: string | null;
}

// The app reads only self check-in since MYK9-2709 (one results rule, resolveClassVisibility.ts).
const VISIBILITY_COLUMNS = 'self_checkin_enabled';
const VISIBILITY_BATCH_SIZE = 100;
/** `CLASS_ENRICHMENT_SHOW_BATCH`: the batched show RPCs take at most this many ids (MYK9-1450). */
const SHOW_BATCH_SIZE = 200;

const HIDE_RULE_COLUMNS =
  'element, level, section, hide_count_fixed, hides_known, sport_templates!inner(organization)';
const TIME_LIMIT_RULE_COLUMNS =
  'element, level, max_time_seconds_fixed, max_time_seconds_min, max_time_seconds_max, has_30_second_warning, hide_count_fixed, hide_count_min, hide_count_max, hides_known, distraction_count_min, distraction_count_max, area_count, has_blank, timer_mode, odors, sport_templates!inner(organization)';

const unique = (values: readonly (string | null | undefined)[]): string[] => [
  ...new Set(values.filter((value): value is string => !!value)),
];

/** `getTrialRegistry`: a blank registry reads as AKC. */
const registryOf = (trial: TrialRow | undefined): string => trial?.registry_id?.trim() || 'AKC';

async function readTrials(
  ctx: ReaderContext,
  columns: string,
  trialIds: readonly string[]
): Promise<TrialRow[] | null> {
  const out = await ctx.request<TrialRow>('classes (enrichment)', () =>
    ctx.client.from('trials').select(columns).in('id', trialIds).abortSignal(ctx.signal)
  );
  return out.ok ? out.rows : null;
}

async function readByIds(
  ctx: ReaderContext,
  table: string,
  key: string,
  ids: readonly string[]
): Promise<boolean> {
  if (ids.length === 0) return true;
  const out = await ctx.request(`classes (enrichment)`, () =>
    ctx.client
      .from(table)
      .select(`${key}, ${VISIBILITY_COLUMNS}`)
      .in(key, ids as string[])
      .abortSignal(ctx.signal)
  );
  return out.ok;
}

/** The one `trials` read `enrichClassRows` shares with its four stages (MYK9-1345). */
type PreloadedTrials = readonly TrialRow[] | undefined;

async function resolveVisibility(
  ctx: ReaderContext,
  rows: readonly EnrichableClassRow[],
  preloaded: PreloadedTrials
): Promise<boolean> {
  const scoped = [
    ...new Map(rows.filter(row => row.trial_id).map(row => [String(row.id), row])).values(),
  ];
  for (let offset = 0; offset < scoped.length; offset += VISIBILITY_BATCH_SIZE) {
    const batch = scoped.slice(offset, offset + VISIBILITY_BATCH_SIZE);
    const trialIds = unique(batch.map(row => String(row.trial_id)));
    const trials = preloaded
      ? preloaded.filter(trial => trialIds.includes(trial.id))
      : await readTrials(ctx, 'id, show_id', trialIds);
    // A failed read throws in the application and ends the stage.
    if (!trials) return false;
    const showIds = unique(trials.map(trial => trial.show_id));
    const reads = await Promise.all([
      readByIds(ctx, 'show_visibility_settings', 'show_id', showIds),
      readByIds(ctx, 'trial_visibility_overrides', 'trial_id', trialIds),
      readByIds(
        ctx,
        'class_visibility_overrides',
        'class_id',
        batch.map(row => String(row.id))
      ),
    ]);
    if (reads.includes(false)) return false;
  }
  return true;
}

async function resolveHideCounts(
  ctx: ReaderContext,
  rows: readonly EnrichableClassRow[],
  preloaded: PreloadedTrials
): Promise<boolean> {
  const trialIds = unique(rows.map(row => row.trial_id));
  if (trialIds.length === 0) return true;
  const trials = preloaded ?? (await readTrials(ctx, 'id, show_id, registry_id', trialIds));
  if (!trials) return false;

  const outcomes: boolean[] = [];
  const registryIds = unique(trials.map(trial => trial.registry_id));
  if (registryIds.length > 0) {
    const rules = await ctx.request('classes (enrichment)', () =>
      ctx.client
        .from('sport_class_rules')
        .select(HIDE_RULE_COLUMNS)
        .in('sport_templates.organization', registryIds)
        .eq('hides_known', true)
        .not('hide_count_fixed', 'is', null)
        .abortSignal(ctx.signal)
    );
    outcomes.push(rules.ok);
  }

  // MYK9-1450: one batched call per CLASS_ENRICHMENT_SHOW_BATCH shows, as the application sends.
  const batches = await Promise.all(
    showIdBatches(sortedShowIds(trials)).map(batch =>
      ctx.request('classes (enrichment)', () =>
        ctx.client.rpc('get_shows_class_hide_counts', { p_show_ids: batch }).abortSignal(ctx.signal)
      )
    )
  );
  return [...outcomes, ...batches.map(batch => batch.ok)].every(Boolean);
}

/** The distinct show ids, sorted, as the application sends them. */
function sortedShowIds(trials: ReadonlyArray<TrialRow>): string[] {
  return unique(trials.map(trial => trial.show_id)).sort();
}

/** `showIdBatches`: lists of at most SHOW_BATCH_SIZE ids. */
function showIdBatches(ids: readonly string[]): string[][] {
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += SHOW_BATCH_SIZE)
    batches.push(ids.slice(i, i + SHOW_BATCH_SIZE));
  return batches;
}

async function resolveTimeLimitRules(
  ctx: ReaderContext,
  rows: readonly EnrichableClassRow[],
  preloaded: PreloadedTrials
): Promise<boolean> {
  const withTrial = rows.filter(row => row.trial_id);
  const trialIds = unique(withTrial.map(row => row.trial_id));
  if (trialIds.length === 0) return true;
  const trials = preloaded ?? (await readTrials(ctx, 'id, registry_id', trialIds));
  if (!trials) return false;
  const byId = new Map(trials.map(trial => [trial.id, trial]));
  const registries = [...new Set(withTrial.map(row => registryOf(byId.get(String(row.trial_id)))))];
  const out = await ctx.request('classes (enrichment)', () =>
    ctx.client
      .from('sport_class_rules')
      .select(TIME_LIMIT_RULE_COLUMNS)
      .in('sport_templates.organization', registries)
      .abortSignal(ctx.signal)
  );
  return out.ok;
}

async function resolveJudgeNames(
  ctx: ReaderContext,
  rows: readonly EnrichableClassRow[],
  preloaded: PreloadedTrials
): Promise<boolean> {
  const trialIds = unique(rows.map(row => row.trial_id));
  if (trialIds.length === 0) return true;
  const trials = preloaded ?? (await readTrials(ctx, 'id, show_id', trialIds));
  if (!trials) return false;
  // MYK9-1450: one get_shows_judges call per batch of shows, as fetchShowsJudgeNameParts sends.
  const batches = await Promise.all(
    showIdBatches(sortedShowIds(trials)).map(batch =>
      ctx.request('classes (enrichment)', () =>
        ctx.client.rpc('get_shows_judges', { p_show_ids: batch }).abortSignal(ctx.signal)
      )
    )
  );
  return batches.every(batch => batch.ok);
}

/** The four stages together; true only when every lookup answered (the app's `clean`). */
async function runStages(
  ctx: ReaderContext,
  rows: readonly EnrichableClassRow[],
  preloaded: PreloadedTrials
): Promise<boolean> {
  const answers = await Promise.all([
    resolveVisibility(ctx, rows, preloaded),
    resolveHideCounts(ctx, rows, preloaded),
    resolveTimeLimitRules(ctx, rows, preloaded),
    resolveJudgeNames(ctx, rows, preloaded),
  ]);
  return answers.every(Boolean);
}

/**
 * `resolveClassEnrichment`: a delta whose classes are all held, fresh and unchanged makes no
 * request (MYK9-1360, MYK9-3028). Otherwise one `trials` read when a trial's show is unknown,
 * then the four stages together for the classes that missed, as `enrichClassRows` runs them
 * since MYK9-1345. A failed shared read hands the stages `undefined`, so each reads `trials`
 * itself, exactly as the application falls back, and nothing is remembered.
 */
export async function enrichClassRows(
  ctx: ReaderContext,
  rows: readonly EnrichableClassRow[]
): Promise<void> {
  const cache = ctx.enrichmentCache;
  const startedGeneration = cache.startedGeneration;
  const trialIds = unique(rows.map(row => row.trial_id));
  let trials: readonly TrialRow[] | null = null;
  if (cache.hasUnknownTrial(trialIds)) {
    trials = await readTrials(ctx, 'id, show_id, registry_id', trialIds);
    if (!trials) {
      await runStages(ctx, rows, undefined);
      return;
    }
    cache.learnTrials(trials);
  }
  const missed = cache.misses(rows);
  if (missed.length === 0) return;
  const missedTrialIds = unique(missed.map(row => row.trial_id));
  const preloaded: PreloadedTrials =
    trials && missed.length === rows.length
      ? trials
      : missedTrialIds.length === 0
        ? []
        : ((await readTrials(ctx, 'id, show_id, registry_id', missedTrialIds)) ?? undefined);
  if (await runStages(ctx, missed, preloaded)) cache.remember(missed, startedGeneration);
}
