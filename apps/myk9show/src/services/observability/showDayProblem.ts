import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';

/**
 * MYK9-2402: a device tells the server about a show-day problem only it can see, so the
 * operator's phone is paged (report_show_day_problem inserts one urgent operator alert; the
 * existing insert trigger pages it). Online-only RPC, like the rest of the admin alerting.
 *
 * Reporting is best effort and must never reach the work that was observed: scoring, the
 * sync engine. It never throws; a failure is logged. Each caller reports an incident once per
 * app session and never retries (owner decision 2026-12-03): the server pages once per kind,
 * show and show-local day, and a missed report is caught by the next natural observation.
 */
export type ShowDayProblemKind = 'score_stuck' | 'short_download';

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

/**
 * Sends one report; nothing while signed out. Never throws. Resolves true once a signed-in
 * attempt was made, whatever the server answered: that attempt is the incident's one report.
 * False means nothing was sent (signed out, or the session could not be read), so the caller may
 * report the same incident at its next observation.
 */
export async function reportShowDayProblem(
  kind: ShowDayProblemKind,
  showId?: string
): Promise<boolean> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return false;
  } catch (error) {
    warn(kind, error instanceof Error ? error.message : String(error));
    return false;
  }
  try {
    const { error } = await supabase.rpc('report_show_day_problem', {
      p_kind: kind,
      ...(showId ? { p_show_id: showId } : {}),
    });
    if (error) warn(kind, error.message);
  } catch (error) {
    warn(kind, error instanceof Error ? error.message : String(error));
  }
  return true;
}
