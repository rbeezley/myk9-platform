/**
 * Who holds the database connections during a run (MYK9-3608). Memory on the
 * instance follows the number of open API connections, so a run has to record
 * them by source, with the API's own connection limit beside them.
 *
 * The counts ride on the 2 s connection probe (no extra query or connection) and
 * one in every 15 s is kept. The limit comes from the Metrics API response the
 * sampler already reads.
 */

export const CONNECTION_SAMPLE_INTERVAL_MS = 15_000;

/**
 * A select-list column: `{"<role> <application>": connections}` for this database.
 * The application name is bounded so one client cannot bloat the artifact.
 */
export const CONNECTION_SOURCES_COLUMN_SQL = `(
  SELECT json_object_agg(source, connections)
  FROM (
    SELECT coalesce(usename, '(none)') || ' / '
             || coalesce(nullif(left(application_name, 60), ''), '(unnamed)') AS source,
           count(*) AS connections
    FROM pg_stat_activity
    WHERE datname = current_database()
    GROUP BY 1
  ) AS by_source
)`;

export type ConnectionSources = Readonly<Record<string, number>>;

export interface ConnectionSample {
  readonly atMs: number;
  readonly total: number;
  readonly bySource: ConnectionSources;
}

/** `undefined` for anything unreadable: the sources are diagnostics and never fail a probe. */
export function parseConnectionSources(text: string): ConnectionSources | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    const entries = Object.entries(value);
    return entries.every(([, count]) => Number.isSafeInteger(count))
      ? (value as ConnectionSources)
      : undefined;
  } catch {
    return undefined;
  }
}

export function connectionSeries() {
  const samples: ConnectionSample[] = [];
  return {
    observe(atMs: number, total: number, bySource: ConnectionSources | undefined) {
      if (!bySource) return;
      const last = samples.at(-1);
      // A second of slack: a probe that lands a few ms early must not cost 2 s more.
      if (last && atMs - last.atMs < CONNECTION_SAMPLE_INTERVAL_MS - 1_000) return;
      samples.push({ atMs, total, bySource });
    },
    samples: (): ConnectionSample[] => [...samples],
  };
}

/**
 * PostgREST's configured pool size, from its `pgrst_db_pool_max` gauge.
 * `undefined` when the Metrics API response does not carry it.
 */
export function parseApiPoolMax(metrics: string): number | undefined {
  const match = /^pgrst_db_pool_max(?:\{[^}]*\})?[ \t]+(\d+(?:\.0*)?)(?:[ \t]+\d+)?[ \t]*$/m.exec(
    metrics
  );
  return match ? Number(match[1]) : undefined;
}

export function renderConnectionSources(
  samples: readonly ConnectionSample[] | undefined,
  apiPoolMax: number | undefined
): string {
  const peaks = new Map<string, number>();
  for (const sample of samples ?? []) {
    for (const [source, count] of Object.entries(sample.bySource)) {
      peaks.set(source, Math.max(peaks.get(source) ?? 0, count));
    }
  }
  const bySource = [...peaks]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([source, count]) => `${source.replace(/[|\r\n]/g, ' ')}: ${count}`);
  return [
    `- API connection limit (pgrst_db_pool_max): ${
      apiPoolMax ??
      'not reported by the Metrics API; read "maximum size of N connections" in the API log'
    }`,
    bySource.length > 0
      ? `- Peak connections by source (role / application, ${samples?.length} samples 15 s apart; each source peaks on its own, so these do not add up): ${bySource.join('; ')}`
      : '- Peak connections by source: n/a (no sample carried sources)',
  ].join('\n');
}
