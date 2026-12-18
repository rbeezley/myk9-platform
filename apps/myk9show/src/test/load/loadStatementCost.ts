import type { PlatformObservation, StatementDelta } from './loadEvaluation';

/**
 * Database cost evidence (MYK9-3200).
 *
 * Pass/fail runs on a saturated Micro all read 99.9% CPU, so they cannot say whether an
 * efficiency fix helped. The cost of a run in database terms (total statement time, and
 * that time per session) can be compared run to run, and between probes, even when the
 * database was never saturated.
 */

export interface StatementSnapshotRow {
  calls: number;
  rows: number;
  totalExecTimeMs: number;
}

export interface StatementTotals {
  /** Distinct statements that ran at least once in the window. */
  statements: number;
  calls: number;
  totalExecTimeMs: number;
}

export const TOP_STATEMENTS_IN_EVIDENCE = 15;
export const STATEMENT_TEXT_CHARS = 160;
/** A per-minute rate over a shorter window is rounding noise, so it is left out. */
const MIN_RATE_WINDOW_MINUTES = 0.5;

/** All statements, not only the top 20 kept in `statementDeltas`. */
export function statementTotals(
  baseline: ReadonlyMap<string, StatementSnapshotRow>,
  finalSnapshot: ReadonlyMap<string, StatementSnapshotRow>
): StatementTotals {
  const totals: StatementTotals = { statements: 0, calls: 0, totalExecTimeMs: 0 };
  for (const [queryId, finalValue] of finalSnapshot) {
    const initial = baseline.get(queryId);
    const calls = Math.max(0, finalValue.calls - (initial?.calls ?? 0));
    if (calls === 0) continue;
    totals.statements += 1;
    totals.calls += calls;
    totals.totalExecTimeMs += Math.max(
      0,
      finalValue.totalExecTimeMs - (initial?.totalExecTimeMs ?? 0)
    );
  }
  return totals;
}

export const WITHHELD_STATEMENT_TEXT = '(utility or non-DML statement; text withheld)';

/**
 * The evidence is uploaded to public workflow artifacts, so raw statement text must never be
 * published. pg_stat_statements replaces constants with $n only for plannable DML; utility
 * statements (SET, ALTER ROLE, DO, COPY) and comments keep their literals. This keeps the text
 * of SELECT/INSERT/UPDATE/DELETE/WITH after stripping comments, in this database only, and
 * withholds everything else (MYK9-2932 refuses to expose raw text for the same reason).
 *
 * queryid is a signed bigint; anything else is refused rather than put into SQL.
 */
export function statementTextSql(queryIds: readonly string[]): string {
  if (queryIds.length === 0) throw new Error('No statement ids to look up.');
  for (const id of queryIds) {
    if (!/^-?\d{1,20}$/.test(id)) throw new Error('Statement id was not a bigint.');
  }
  const stripped = `regexp_replace(regexp_replace(query, '/\\*.*?\\*/', ' ', 'g'), '--[^\n]*', ' ', 'g')`;
  return `
SELECT queryid::text,
  CASE WHEN ${stripped} ~* '^\\s*(select|insert|update|delete|with)\\s'
    THEN left(regexp_replace(${stripped}, '\\s+', ' ', 'g'), ${STATEMENT_TEXT_CHARS})
    ELSE '${WITHHELD_STATEMENT_TEXT}'
  END
FROM pg_stat_statements
WHERE queryid IN (${queryIds.join(', ')})
  AND dbid = (SELECT oid FROM pg_database WHERE datname = current_database());
`;
}

/** One `id|text` line per statement; the text may itself contain `|`. */
export function parseStatementTexts(output: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const separator = line.indexOf('|');
    if (separator <= 0) continue;
    const id = line.slice(0, separator);
    // The same statement can appear once per user or database; the first text is enough.
    if (!texts.has(id)) texts.set(id, line.slice(separator + 1));
  }
  return texts;
}

export function attachStatementText(
  deltas: readonly StatementDelta[],
  texts: ReadonlyMap<string, string>
): StatementDelta[] {
  return deltas.map(delta => {
    const query = texts.get(delta.queryId);
    return query === undefined ? delta : { ...delta, query };
  });
}

const HARNESS_TELEMETRY =
  /pg_stat_statements|pg_stat_activity|cron\.job_run_details|system_health_snapshots/i;

function round(value: number, places = 1): string {
  const factor = 10 ** places;
  return String(Math.round(value * factor) / factor);
}

function tableCell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('`', "'");
}

export interface DatabaseCostInput {
  platform: Pick<PlatformObservation, 'statementDeltas' | 'statementTotals'> | undefined;
  /** Sessions that generated the load. */
  sessions: number;
  /** Length of the measured window, for a per-minute figure. */
  windowMs?: number;
  heading?: string;
}

/** The evidence section. Says plainly when the sampler gave nothing to divide. */
export function renderDatabaseCost(input: DatabaseCostInput): string {
  const heading = input.heading ?? '## Database cost';
  const { platform, sessions } = input;
  const totals = platform?.statementTotals;
  if (!platform || !totals) {
    return `${heading}\n\n- Unavailable: the sampler recorded no statement totals (pg_stat_statements read failed, or an older artifact).`;
  }
  const perSession = sessions > 0 ? totals.totalExecTimeMs / sessions : Number.NaN;
  const minutes = input.windowMs && input.windowMs > 0 ? input.windowMs / 60_000 : Number.NaN;
  const lines = [
    `- Total database time: ${round(totals.totalExecTimeMs / 1_000, 2)} s over ${totals.calls} calls (${totals.statements} distinct statements)`,
    `- Sessions: ${sessions}`,
    `- Database time per session: ${Number.isFinite(perSession) ? `${round(perSession)} ms` : 'not available (no sessions)'}${
      Number.isFinite(perSession) && Number.isFinite(minutes) && minutes >= MIN_RATE_WINDOW_MINUTES
        ? ` (${round(perSession / minutes)} ms per session per minute over ${round(minutes)} min)`
        : ''
    }`,
    `- Calls per session: ${sessions > 0 ? round(totals.calls / sessions) : 'not available'}`,
    '- Includes everything on the project in the window (other users, cron, and the harness sampler\'s own queries, marked "harness" below). Compare only like with like: same sessions, window and data.',
  ];
  const top = [...platform.statementDeltas]
    .sort((left, right) => right.totalExecTimeMs - left.totalExecTimeMs)
    .slice(0, TOP_STATEMENTS_IN_EVIDENCE);
  const rows = top.map((delta, index) => {
    const share =
      totals.totalExecTimeMs > 0 ? (delta.totalExecTimeMs / totals.totalExecTimeMs) * 100 : 0;
    const query = delta.query
      ? `${HARNESS_TELEMETRY.test(delta.query) ? '(harness) ' : ''}${tableCell(delta.query)}`
      : `id ${delta.queryId}`;
    return `| ${index + 1} | ${delta.calls} | ${round(delta.meanExecTimeMs, 2)} | ${round(delta.totalExecTimeMs)} | ${round(share)}% | ${sessions > 0 ? round(delta.totalExecTimeMs / sessions) : '-'} | ${query} |`;
  });
  const table =
    rows.length === 0
      ? '\nNo statements ran in the window.'
      : `\n\n| # | Calls | Mean ms | Total ms | Share | Per session ms | Statement |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}`;
  return `${heading}\n\n${lines.join('\n')}${table}`;
}
