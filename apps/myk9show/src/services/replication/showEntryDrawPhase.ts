/**
 * MYK9-3072: how a show takes entries, carried on the replicated `shows` row so an offline desk on
 * any device knows it (not only a device that once asked the server). Read-only here: the secretary's
 * method setting writes `entry_method` directly (saveEntryMethod), and only the draw writes
 * `entry_draw_ran_at`, so neither field is ever part of a replica write.
 */
export type ShowEntryPhase = 'first_received' | 'random_draw';

export interface ShowEntryDrawFacts {
  /** shows.entry_method: 'random_draw' or 'first_received'; absent on a row read before it existed. */
  entryMethod?: ShowEntryPhase | undefined;
  /** shows.entry_draw_ran_at: when the show's draw ran; null = not run. */
  entryDrawRanAt?: string | null | undefined;
}

/** Replica fields from a `shows` row (absent columns read as absent, never as a default). */
export function showEntryDrawFactsFromRow(row: object): ShowEntryDrawFacts {
  const columns = row as Record<string, unknown>;
  const facts: ShowEntryDrawFacts = {};
  const method = columns.entry_method;
  if (method === 'random_draw' || method === 'first_received') facts.entryMethod = method;
  if ('entry_draw_ran_at' in columns) {
    const ranAt = columns.entry_draw_ran_at;
    facts.entryDrawRanAt = typeof ranAt === 'string' ? ranAt : null;
  }
  return facts;
}

/**
 * The same answer as the server's `public.show_entry_phase`, from a replicated row: 'random_draw'
 * while a draw show has not run its draw. `null` when the row predates the method column, so the
 * caller can tell "not known" from "first received".
 */
export function entryPhaseFromFacts(facts: ShowEntryDrawFacts): ShowEntryPhase | null {
  if (facts.entryMethod === undefined) return null;
  if (facts.entryMethod !== 'random_draw') return 'first_received';
  // A draw show whose copy predates the draw-ran column: refuse until a sync says the draw has run.
  return facts.entryDrawRanAt ? 'first_received' : 'random_draw';
}

/**
 * A copy of a show read before these columns reached the app carries no method at all, and an
 * incremental sync never re-reads an unchanged row. When any held show lacks it, the shows sync
 * runs in full once, so every staff device learns which shows take entries by draw.
 */
export function needsEntryPhaseRefresh(
  rows: readonly (ShowEntryDrawFacts & { _localOnly?: boolean | undefined })[]
): boolean {
  // A show created on this device and not yet sent has no server copy to read.
  return rows.some(row => row.entryMethod === undefined && row._localOnly !== true);
}
