import {
  CONNECTION_SOURCES_COLUMN_SQL,
  parseConnectionSources,
  renderConnectionSources,
  type ConnectionSample,
  type ConnectionSources,
} from './loadPlatformConnections';

/**
 * What Postgres itself reported during the run (MYK9-3229), from the telemetry
 * connection the sampler already holds. Measured counts, with the limits of what
 * SQL can see stated in the report.
 *
 * It cannot see requests queued in PostgREST's or the pooler's connection pool,
 * HTTP 504s, or statements cancelled by `statement_timeout` (those leave only a
 * log line). Those are read from Supabase logs after the run.
 */

/**
 * Connections, those running a statement, and those running one that is blocked on
 * a lock, I/O, a buffer or an inter-process wait. The probe's own backend is
 * excluded from both, so an idle database reports zero running statements. Same single query and cost as
 * the old bare connection count, which the first column still is. The last column
 * breaks the count down by source (MYK9-3608).
 */
export const CONNECTION_ACTIVITY_SQL = `
SELECT count(*),
       count(*) FILTER (WHERE state = 'active' AND pid <> pg_backend_pid()),
       count(*) FILTER (
         WHERE state = 'active' AND pid <> pg_backend_pid()
           AND wait_event_type IN ('Lock', 'LWLock', 'IO', 'BufferPin', 'IPC')
       ),
       ${CONNECTION_SOURCES_COLUMN_SQL}
FROM pg_stat_activity
WHERE datname = current_database();
`;

export const DATABASE_COUNTERS_SQL = `
SELECT xact_rollback, deadlocks, temp_files, temp_bytes, conflicts
FROM pg_stat_database
WHERE datname = current_database();
`;

export interface ConnectionActivity {
  readonly connections: number;
  /** Absent when the answer was only a count. */
  readonly active?: number;
  readonly waiting?: number;
  readonly bySource?: ConnectionSources;
}

export function parseConnectionActivity(output: string): ConnectionActivity {
  // The sources come last: an application name may itself contain the separator.
  const [count, active, waiting, ...rest] = output.trim().split('|');
  const toInt = (value: string | undefined) =>
    value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
      ? Number(value)
      : undefined;
  const connections = toInt(count);
  if (connections === undefined) throw new Error('Platform connection telemetry was invalid.');
  const parsedActive = toInt(active);
  const parsedWaiting = toInt(waiting);
  const bySource = parseConnectionSources(rest.join('|'));
  return {
    connections,
    ...(bySource ? { bySource } : {}),
    ...(parsedActive !== undefined && parsedWaiting !== undefined
      ? { active: parsedActive, waiting: parsedWaiting }
      : {}),
  };
}

export interface DatabaseCounters {
  readonly rollbacks: number;
  readonly deadlocks: number;
  readonly tempFiles: number;
  readonly tempBytes: number;
  readonly conflicts: number;
}

export function parseDatabaseCounters(output: string): DatabaseCounters {
  const values = output.trim().split('|').map(Number);
  if (values.length !== 5 || values.some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error('Platform database counters were invalid.');
  }
  const [rollbacks, deadlocks, tempFiles, tempBytes, conflicts] = values;
  return { rollbacks, deadlocks, tempFiles, tempBytes, conflicts };
}

export interface DatabaseActivityObservation {
  /** Peak statements running at once, and peak of those blocked on a lock, I/O or buffer. */
  readonly peakActive?: number;
  readonly peakWaiting?: number;
  /** Counter growth over the run. Absent when either read failed or the counters reset. */
  readonly deltas?: DatabaseCounters;
  /** Connections by source, one sample every 15 s (MYK9-3608). */
  readonly connectionSeries?: readonly ConnectionSample[];
  /** The API's connection limit, when the Metrics API reports it. */
  readonly apiPoolMax?: number;
}

/** A counter that went backwards means a restart; its growth is unknowable, not zero. */
export function databaseCounterDeltas(
  before: DatabaseCounters | undefined,
  after: DatabaseCounters | undefined
): DatabaseCounters | undefined {
  if (!before || !after) return undefined;
  const keys = ['rollbacks', 'deadlocks', 'tempFiles', 'tempBytes', 'conflicts'] as const;
  if (keys.some(key => after[key] < before[key])) return undefined;
  return {
    rollbacks: after.rollbacks - before.rollbacks,
    deadlocks: after.deadlocks - before.deadlocks,
    tempFiles: after.tempFiles - before.tempFiles,
    tempBytes: after.tempBytes - before.tempBytes,
    conflicts: after.conflicts - before.conflicts,
  };
}

export function renderDatabaseActivity(activity: DatabaseActivityObservation | undefined): string {
  const peak = (value: number | undefined) => (value === undefined ? 'n/a' : String(value));
  const deltas = activity?.deltas;
  return [
    `- Statements running at once, peak (measured, 2 s probe): ${peak(activity?.peakActive)}`,
    `- Of those, blocked on a lock, I/O or buffer, peak (measured; not the same as requests waiting for a pooled connection): ${peak(activity?.peakWaiting)}`,
    deltas
      ? `- Over the run (pg_stat_database growth): ${deltas.rollbacks} rollbacks, ${deltas.deadlocks} deadlocks, ${deltas.tempFiles} temp files (${Math.round(deltas.tempBytes / 1024 / 1024)} MB), ${deltas.conflicts} conflicts`
      : '- Over the run (pg_stat_database growth): n/a (a read failed or counters reset)',
    renderConnectionSources(activity?.connectionSeries, activity?.apiPoolMax),
    '- Individual connection states and wait types are unavailable. The active wait total combines Lock, LWLock, IO, BufferPin and IPC.',
    '- Not measured here: requests waiting for a pooled connection, HTTP 504s, connection-acquisition failures, statements cancelled by statement_timeout. Read these from Supabase logs (API gateway and Postgres logs) for the run window',
  ].join('\n');
}
