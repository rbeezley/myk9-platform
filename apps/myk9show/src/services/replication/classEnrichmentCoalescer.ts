/**
 * MYK9-3232: class passes that reach their enrichment together share one set of lookups.
 *
 * A show syncs one trial at a time, so ten trials meant ten rounds of the same eight reads
 * (trials, the three visibility tables, the two rule reads, judges, hide counts). The lookups
 * are keyed by class id and answer per class, so one call over every waiting pass's rows
 * gives each pass the same answers it would have read alone.
 *
 * A pass waits only while another class pass is still running (it may be about to join). A
 * lone pass, which is every pass on a steady device, enriches at once with no added delay.
 */
import type { ClassEnrichment } from './classEnrichmentCache';
import type { ClassRow } from './replicatedClassRow';

/** How long a pass waits for sibling passes before the shared lookup starts. */
export const CLASS_ENRICHMENT_COALESCE_MS = 40;

interface Waiting {
  rows: ClassRow[];
  settle: (result: { enrichment: ClassEnrichment } | { error: unknown }) => void;
}

export type ClassEnrichmentResolver = (rows: ClassRow[]) => Promise<ClassEnrichment>;

/**
 * Wrap `resolve` so passes that arrive within the window share one call. `othersRunning`
 * says whether another class pass is in flight; false skips the wait.
 */
export function createClassEnrichmentCoalescer(
  resolve: ClassEnrichmentResolver,
  othersRunning: () => boolean,
  windowMs: number = CLASS_ENRICHMENT_COALESCE_MS
): ClassEnrichmentResolver {
  let waiting: Waiting[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    timer = undefined;
    const batch = waiting;
    waiting = [];
    const byId = new Map<string, ClassRow>();
    for (const entry of batch) for (const row of entry.rows) byId.set(String(row.id), row);
    resolve([...byId.values()]).then(
      enrichment => batch.forEach(entry => entry.settle({ enrichment })),
      error => batch.forEach(entry => entry.settle({ error }))
    );
  };

  return rows => {
    if (rows.length === 0 || (waiting.length === 0 && !othersRunning())) return resolve(rows);
    return new Promise<ClassEnrichment>((resolvePass, rejectPass) => {
      waiting.push({
        rows,
        settle: outcome =>
          'error' in outcome ? rejectPass(outcome.error) : resolvePass(outcome.enrichment),
      });
      timer ??= setTimeout(flush, windowMs);
    });
  };
}
