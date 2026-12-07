// MYK9-2845: the run's own start and finish, so the health board's "Nightly
// payout schedule" check can tell a run that really started from a request
// pg_cron merely queued (systemHealthChecks.ts, payoutRunCheck.ts).
//
// Best effort on purpose. A record that cannot be written is logged and the
// payouts go ahead: the health check then reads "never started" or "never
// finished", which is a loud false alarm, never a silent missed payout.

/** The header nightly-show-payouts adds (20261207024300). Only a request
 * carrying it is recorded: an operator's manual run is not the scheduled one,
 * and must not stand in for a scheduled request that was refused. */
export const PAYOUT_TRIGGER_HEADER = 'x-payout-trigger';

export function isScheduledRun(req: Request): boolean {
  return req.headers.get(PAYOUT_TRIGGER_HEADER) === 'schedule';
}

/** The one Supabase call this needs, so tests can pass a fake. */
export interface RunRecordClient {
  rpc(
    fn: string,
    args?: Record<string, unknown>
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/** Record the start. Returns the start time the database stored, which the
 * finish must echo, or null when it could not be recorded. */
export async function recordRunStarted(client: RunRecordClient): Promise<string | null> {
  try {
    const { data, error } = await client.rpc('record_payout_run_started');
    if (error) {
      console.error('Payout run start not recorded:', error.message);
      return null;
    }
    return typeof data === 'string' ? data : null;
  } catch (err) {
    console.error('Payout run start not recorded:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Record the finish from the response the run is about to return: any non-2xx
 * is an error, with the body's `error` as the reason when it has one. */
export async function recordRunFinished(
  client: RunRecordClient,
  startedAt: string | null,
  response: Response
): Promise<void> {
  if (!startedAt) return;
  const ok = response.ok;
  let detail: string | null = null;
  if (!ok) {
    detail = `HTTP ${response.status}`;
    try {
      const body = (await response.clone().json()) as { error?: unknown };
      if (typeof body?.error === 'string' && body.error.trim()) detail = body.error.trim();
    } catch {
      // A body that is not JSON keeps the status line as the reason.
    }
  }
  try {
    const { error } = await client.rpc('record_payout_run_finished', {
      p_started_at: startedAt,
      p_ok: ok,
      p_detail: detail,
    });
    if (error) console.error('Payout run finish not recorded:', error.message);
  } catch (err) {
    console.error('Payout run finish not recorded:', err instanceof Error ? err.message : err);
  }
}
