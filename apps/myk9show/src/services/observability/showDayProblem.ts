import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';

/**
 * MYK9-2402: a device tells the server about a show-day problem only it can see, so the
 * operator's phone is paged (report_show_day_problem inserts one urgent operator alert; the
 * existing insert trigger pages it). Online-only RPC, like the rest of the admin alerting.
 *
 * Reporting is best effort and must never reach the work that was observed: scoring, the
 * sync engine. It never throws; a failure is logged and returned as an outcome, so the caller
 * marks an incident reported only when the server took it (incidentReports.ts).
 */
export type ShowDayProblemKind = 'score_stuck' | 'short_download';

/**
 * What came of one report:
 * - `reported`, `already_open`: the server has the incident (new row, or one already open).
 * - `rate_limited`: the server refused this time; try again later.
 * - `signed_out`: nobody is signed in, so nothing was sent and nothing is owed a retry delay.
 * - `error`: the call failed or was refused (permission, network); try again later.
 */
export type ShowDayProblemOutcome =
  'reported' | 'already_open' | 'rate_limited' | 'signed_out' | 'error';

/** A score unsent this long while the device is online is reported (owner decision 2026-11-28). */
export const SCORE_STUCK_AFTER_MS = 10 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Replicated tables whose sync scope value is a show id (entries: "In myK9Show this scope value
 * is the Show ID"; trials: eq show_id). Every other scope is a trial, club or owner id, and an
 * unscoped download (the people directory) has none: those report with no show.
 */
const SHOW_SCOPED_TABLES: ReadonlySet<string> = new Set(['entries', 'trials']);

/** The show id of a replica scope, or undefined when the scope is not one. */
export function showIdOfReplicaScope(
  tableName: string,
  scope: string | undefined
): string | undefined {
  if (!scope || !SHOW_SCOPED_TABLES.has(tableName) || !UUID.test(scope)) return undefined;
  return scope;
}

function warn(kind: ShowDayProblemKind, reason: string): void {
  logger.warn(`Could not report ${kind}: ${reason}`, 'show-day-problem');
}

export async function reportShowDayProblem(
  kind: ShowDayProblemKind,
  showId?: string
): Promise<ShowDayProblemOutcome> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return 'signed_out';
    const { data, error } = await supabase.rpc('report_show_day_problem', {
      p_kind: kind,
      ...(showId ? { p_show_id: showId } : {}),
    });
    if (error) {
      warn(kind, error.message);
      return 'error';
    }
    if (data === 'reported' || data === 'already_open' || data === 'rate_limited') return data;
    warn(kind, `unexpected answer ${String(data)}`);
    return 'error';
  } catch (error) {
    warn(kind, error instanceof Error ? error.message : String(error));
    return 'error';
  }
}
