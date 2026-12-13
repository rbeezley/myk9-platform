/**
 * What the application remembers between classes deltas so a pass over classes it already
 * enriched makes no follow-up reads (`services/replication/classEnrichmentCache.ts`, MYK9-1360).
 *
 * Restated rather than imported for the reason in `loadVirtualUserContext.ts`. One instance
 * lives as long as one virtual user, as the application's cache lives as long as one device.
 * The safety overlap re-returns the newest classes on every pass, so without this the reader
 * re-asked every follow-up each minute and measured a load the application never sends
 * (MYK9-3028).
 */

/** `CLASS_ENRICHMENT_TTL_MS`: how long a show's enrichment is trusted. */
export const ENRICHMENT_TTL_MS = 5 * 60 * 1000;

/** The class columns the cached values derive from; the rest of a class row is irrelevant. */
export interface EnrichmentKeyRow {
  readonly id: string | number;
  readonly trial_id?: string | null;
  readonly element?: string | null;
  readonly level?: string | null;
  readonly section?: string | null;
  readonly time_limit_seconds?: number | null;
  readonly time_limit_area2_seconds?: number | null;
  readonly time_limit_area3_seconds?: number | null;
}

/** `signatureOf`: a class edited in any of these is a miss. */
const signatureOf = (row: EnrichmentKeyRow): string =>
  JSON.stringify([
    row.trial_id,
    row.element,
    row.level,
    row.section,
    row.time_limit_seconds,
    row.time_limit_area2_seconds,
    row.time_limit_area3_seconds,
  ]);

interface ShowEntry {
  storedAt: number;
  /** Class id to the signature its values were resolved from. */
  classes: Map<string, string>;
}

export class EnrichmentCache {
  /** A trial never changes show, so a known trial needs no `trials` read. */
  private readonly showByTrial = new Map<string, string | null>();
  private readonly entries = new Map<string, ShowEntry>();
  /** `assignmentSeenAt`: the `updated_at` each judge assignment was last invalidated for. */
  private readonly assignmentSeenAt = new Map<string, string>();
  /** Bumped by every invalidation, so a read that started before one never writes back. */
  private generation = 0;

  /** The generation to hand `remember` when a lookup starts. */
  get startedGeneration(): number {
    return this.generation;
  }

  /**
   * `invalidateClassEnrichmentForChangedAssignments`: a judge-assignment delta drops the shows
   * whose assignment is new or changed; the overlap's re-returned row drops nothing. A row with
   * no show drops everything.
   */
  noteAssignments(
    rows: ReadonlyArray<{
      id?: string | number;
      updated_at?: string | null;
      show_id?: string | null;
      classes?: { trials?: { show_id?: string | null } | null } | null;
    }>
  ): void {
    const shows: Array<string | null | undefined> = [];
    for (const row of rows) {
      const stamp = row.updated_at ?? '';
      const id = String(row.id);
      if (stamp && this.assignmentSeenAt.get(id) === stamp) continue;
      this.assignmentSeenAt.set(id, stamp);
      shows.push(row.show_id ?? row.classes?.trials?.show_id);
    }
    if (shows.length === 0) return;
    this.generation += 1;
    if (shows.some(showId => !showId)) {
      this.entries.clear();
      this.assignmentSeenAt.clear();
    } else {
      for (const showId of shows) this.entries.delete(showId as string);
    }
  }

  /** True when any trial of these rows has no known show yet. */
  hasUnknownTrial(trialIds: readonly string[]): boolean {
    return trialIds.some(id => !this.showByTrial.has(id));
  }

  learnTrials(trials: ReadonlyArray<{ id: string; show_id?: string | null }>): void {
    for (const trial of trials) this.showByTrial.set(trial.id, trial.show_id ?? null);
  }

  /** The rows whose values are not held fresh and unchanged: the ones that need follow-ups. */
  misses<T extends EnrichmentKeyRow>(rows: readonly T[]): T[] {
    const at = Date.now();
    return rows.filter(row => {
      const showId = row.trial_id ? this.showByTrial.get(row.trial_id) : undefined;
      const entry = showId ? this.entries.get(showId) : undefined;
      const fresh =
        entry !== undefined && at >= entry.storedAt && at - entry.storedAt < ENRICHMENT_TTL_MS;
      return !(fresh && entry.classes.get(String(row.id)) === signatureOf(row));
    });
  }

  /** Remember rows whose every lookup answered; a partial answer is never kept. */
  remember(rows: readonly EnrichmentKeyRow[], startedGeneration: number): void {
    // An invalidation landed while the lookups were on the wire: they may predate it.
    if (startedGeneration !== this.generation) return;
    const at = Date.now();
    for (const row of rows) {
      const showId = row.trial_id ? this.showByTrial.get(row.trial_id) : undefined;
      if (!showId) continue;
      let entry = this.entries.get(showId);
      if (!entry || at < entry.storedAt || at - entry.storedAt >= ENRICHMENT_TTL_MS) {
        entry = { storedAt: at, classes: new Map() };
        this.entries.set(showId, entry);
      }
      entry.classes.set(String(row.id), signatureOf(row));
    }
  }
}
