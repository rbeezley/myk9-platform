import type { Json } from '@myk9/supabase';
import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';

/**
 * MYK9-2017: the judge's device tells the server about a score the server refused, so the
 * secretary sees it on Show Desk. A second call, after the refusal: `ringside_update_entry`
 * raises and rolls back, so it cannot record its own refusal (owner decision 2026-12-06).
 * Online-only RPC, like the other show-day reports (showDayProblem.ts).
 *
 * Never throws and never touches the score or the queue. The server keeps one row per change
 * (the queue mutation id), so sending the same refusal twice is harmless.
 */
export interface RefusedScoreReport {
  /** The queue mutation id of the refused version. */
  mutationId: string;
  entryId: string;
  /** The score the device saved, as it would have been sent. */
  fields: Record<string, unknown>;
  /** The judge's own sentence for why (unsentScoreReason), never the server's raw text. */
  reason: string;
  failureKind: 'authorization' | 'permanent' | 'max-retries' | undefined;
}

/**
 * - `done`: the server has it, or will never take it (no role at the show, a bad argument, the
 *   per-show cap). Not sent again this session.
 * - `retry`: nothing reached the server (signed out, no signal, a server hiccup). Try later.
 */
export type RefusedScoreReportOutcome = 'done' | 'retry';

/** Postgres codes the RPC answers with for a report it will never take. */
const FINAL_CODES: ReadonlySet<string> = new Set(['42501', '22023', '54000']);

export async function reportRefusedScore(
  report: RefusedScoreReport
): Promise<RefusedScoreReportOutcome> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return 'retry';
    const { error } = await supabase.rpc('report_refused_score', {
      p_mutation_id: report.mutationId,
      p_entry_id: report.entryId,
      p_fields: report.fields as Json,
      p_reason: report.reason,
      ...(report.failureKind ? { p_failure_kind: report.failureKind } : {}),
    });
    if (!error) return 'done';
    logger.warn(`Could not report a refused score: ${error.message}`, 'refused-score');
    return error.code && FINAL_CODES.has(error.code) ? 'done' : 'retry';
  } catch (error) {
    logger.warn(
      `Could not report a refused score: ${error instanceof Error ? error.message : String(error)}`,
      'refused-score'
    );
    return 'retry';
  }
}
