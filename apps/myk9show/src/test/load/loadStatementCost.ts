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
  /** Statements whose counters reset or vanished mid-window; above zero, the totals are not trustworthy. */
  incomparableStatements: number;
}

export const TOP_STATEMENTS_IN_EVIDENCE = 15;
export const STATEMENT_LABEL_CHARS = 160;
/** A per-minute rate over a shorter window is rounding noise, so it is left out. */
const MIN_RATE_WINDOW_MINUTES = 0.5;

/**
 * All statements, not only the top 20 kept in `statementDeltas`.
 *
 * `incomparableStatements` counts statements whose counters went DOWN or that vanished between
 * the snapshots: pg_stat_statements was reset, or evicted them, so the difference understates
 * the cost. Clamping that to zero would let the run look valid.
 */
export function statementTotals(
  baseline: ReadonlyMap<string, StatementSnapshotRow>,
  finalSnapshot: ReadonlyMap<string, StatementSnapshotRow>
): StatementTotals {
  const totals: StatementTotals = {
    statements: 0,
    calls: 0,
    totalExecTimeMs: 0,
    incomparableStatements: 0,
  };
  for (const [queryId, initial] of baseline) {
    const final = finalSnapshot.get(queryId);
    if (!final || final.calls < initial.calls || final.totalExecTimeMs < initial.totalExecTimeMs) {
      totals.incomparableStatements += 1;
    }
  }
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

/**
 * The evidence goes to PUBLIC workflow artifacts, so no byte of statement text may reach it:
 * pg_stat_statements normalizes constants only for plannable DML and makes no promise for
 * anything else (MYK9-2932 refuses to expose raw text for the same reason), and excerpt
 * filters failed review twice. A label is built from fixed vocabulary only: the leading
 * command, and the NAMES OF public tables, views and functions read from the catalog that the
 * statement mentions. The statement's own text is only ever matched against, never returned.
 *
 * queryid is a signed bigint; anything else is refused rather than put into SQL.
 */
export function statementLabelSql(queryIds: readonly string[]): string {
  if (queryIds.length === 0) throw new Error('No statement ids to look up.');
  for (const id of queryIds) {
    if (!/^-?\d{1,20}$/.test(id)) throw new Error('Statement id was not a bigint.');
  }
  return `
SELECT s.queryid::text,
  left(
    (CASE WHEN s.query ~* '^\\s*select\\s' THEN 'SELECT'
          WHEN s.query ~* '^\\s*insert\\s' THEN 'INSERT'
          WHEN s.query ~* '^\\s*update\\s' THEN 'UPDATE'
          WHEN s.query ~* '^\\s*delete\\s' THEN 'DELETE'
          WHEN s.query ~* '^\\s*with\\s' THEN 'WITH'
          ELSE 'OTHER' END)
    || coalesce((
      SELECT ' ' || string_agg(DISTINCT n.name, ', ' ORDER BY n.name)
      FROM (
        SELECT c.relname::text AS name FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p')
        UNION ALL
        SELECT p.proname::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      ) n
      WHERE s.query ~* ('\\m' || n.name || '\\M')
    ), ''),
    ${STATEMENT_LABEL_CHARS})
FROM pg_stat_statements s
WHERE s.queryid IN (${queryIds.join(', ')})
  AND s.dbid = (SELECT oid FROM pg_database WHERE datname = current_database());
`;
}

/** One `id|label` line per statement. */
export function parseStatementLabels(output: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const separator = line.indexOf('|');
    if (separator <= 0) continue;
    const id = line.slice(0, separator);
    // The same statement can appear once per user; the first label is enough.
    if (!texts.has(id)) texts.set(id, line.slice(separator + 1));
  }
  return texts;
}

export function attachStatementLabels(
  deltas: readonly StatementDelta[],
  labels: ReadonlyMap<string, string>
): StatementDelta[] {
  return deltas.map(delta => {
    const label = labels.get(delta.queryId);
    return label === undefined ? delta : { ...delta, label };
  });
}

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
  /** Time between the two statement snapshots, for a per-minute figure (not the workload duration). */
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
    "- Includes everything on the project between the two snapshots (other users, cron, and the harness sampler's own queries). Statements are named by command and the public tables or functions they mention, never by their text. Compare only like with like: same sessions, window and data.",
  ];
  if (totals.incomparableStatements > 0) {
    lines.unshift(
      `- INVALID COMPARISON: ${totals.incomparableStatements} statement(s) had their counters reset or evicted during the window, so these totals understate the cost.`
    );
  }
  const top = [...platform.statementDeltas]
    .sort((left, right) => right.totalExecTimeMs - left.totalExecTimeMs)
    .slice(0, TOP_STATEMENTS_IN_EVIDENCE);
  const rows = top.map((delta, index) => {
    const share =
      totals.totalExecTimeMs > 0 ? (delta.totalExecTimeMs / totals.totalExecTimeMs) * 100 : 0;
    const query = delta.label ? tableCell(delta.label) : `id ${delta.queryId}`;
    return `| ${index + 1} | ${delta.calls} | ${round(delta.meanExecTimeMs, 2)} | ${round(delta.totalExecTimeMs)} | ${round(share)}% | ${sessions > 0 ? round(delta.totalExecTimeMs / sessions) : '-'} | ${query} |`;
  });
  const table =
    rows.length === 0
      ? '\nNo statements ran in the window.'
      : `\n\n| # | Calls | Mean ms | Total ms | Share | Per session ms | Statement |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}`;
  return `${heading}\n\n${lines.join('\n')}${table}`;
}
