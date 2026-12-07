/**
 * MYK9-2845: did the nightly payout run actually start, and did it finish?
 *
 * pg_cron's `succeeded` for `nightly-show-payouts` only means the net.http_post
 * request was queued. cron-process-payouts records the start and finish of a
 * request marked `x-payout-trigger: schedule` (manual runs are not recorded, so
 * one cannot stand in for a refused scheduled request)
 * (private.payout_run_status, through record_payout_run_started /
 * record_payout_run_finished), and cron-health-check reads that record back with
 * payout_run_last_result(). This module turns the two facts into the
 * `payout_cron` check's verdict when the scheduler says it dispatched:
 *
 *   ok    a run started after the dispatch and recorded a clean finish, or is
 *         still inside its finish window
 *   warn  dispatched moments ago and the run has not started yet; or the run
 *         record could not be read (Unverified, as before MYK9-2845)
 *   fail  the run never started, stopped with an error, or never finished
 *
 * A dispatch alone never reads `ok` (TICKET-2): `ok` needs the function's own
 * record. Deno-free and side-effect free, like its systemHealthChecks.ts siblings.
 */

/** How long after the dispatch the run may take to record its start. */
export const PAYOUT_RUN_START_GRACE_MS = 10 * 60 * 1000;
/** How long a started run may go without recording its finish. The Edge
 * Function's own wall-clock limit is minutes, so this is generous. */
export const PAYOUT_RUN_FINISH_GRACE_MS = 30 * 60 * 1000;
/** pg_cron's `last_end` and the function's `now()` come from the same database
 * clock, but the dispatch's end is written after the request is queued. A start
 * this close before it still belongs to this dispatch; the previous night's run
 * is a day earlier. */
const DISPATCH_CLOCK_SLACK_MS = 5 * 60 * 1000;

export interface PayoutRunFacts {
  startedAt: string | null;
  finishedAt: string | null;
  outcome: 'ok' | 'error' | null;
  detail: string | null;
}

export type PayoutRunRead = { ok: true; run: PayoutRunFacts } | { ok: false; reason: string };

function isoOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

/** Parse what cron-health-check passed as `payout_run`: the RPC's object, `null`
 * (no row), or `{ error }` when the RPC failed. Anything else is unreadable. */
export function parsePayoutRun(raw: unknown): PayoutRunRead {
  if (raw === undefined) return { ok: false, reason: 'the run record was not read' };
  if (raw === null) return { ok: false, reason: 'the run record is missing' };
  if (typeof raw !== 'object') return { ok: false, reason: 'the run record is malformed' };
  const r = raw as Record<string, unknown>;
  if (typeof r.error === 'string') {
    return { ok: false, reason: `the run record could not be read: ${r.error}` };
  }
  const outcome = r.outcome === 'ok' || r.outcome === 'error' ? r.outcome : null;
  return {
    ok: true,
    run: {
      startedAt: isoOrNull(r.started_at),
      finishedAt: isoOrNull(r.finished_at),
      outcome,
      detail: typeof r.detail === 'string' && r.detail.trim() ? r.detail.trim() : null,
    },
  };
}

export interface PayoutRunVerdict {
  status: 'ok' | 'warn' | 'fail';
  detail: string;
  /** True only when the run record could not be read: the board's Unverified. */
  unprovable: boolean;
}

function shortDetail(text: string): string {
  const line = (text.split('\n')[0] ?? text).trim();
  return line.length > 200 ? `${line.slice(0, 197)}...` : line;
}

/**
 * The verdict for a dispatch pg_cron recorded as succeeded at `dispatchedAt`.
 * Called only for that case; every other cron state keeps its own verdict.
 */
export function judgePayoutRun(
  dispatchedAt: string,
  read: PayoutRunRead,
  now: number
): PayoutRunVerdict {
  if (!read.ok) {
    return {
      status: 'warn',
      detail: `last run sent the payout request, but this check cannot confirm the payout run started (${read.reason})`,
      unprovable: true,
    };
  }
  const dispatchedMs = Date.parse(dispatchedAt);
  const { run } = read;
  const startedMs = run.startedAt ? Date.parse(run.startedAt) : NaN;
  const startedForThisDispatch =
    Number.isFinite(startedMs) && startedMs >= dispatchedMs - DISPATCH_CLOCK_SLACK_MS;

  if (!startedForThisDispatch) {
    if (now - dispatchedMs < PAYOUT_RUN_START_GRACE_MS) {
      return {
        status: 'warn',
        detail: `sent the payout request at ${dispatchedAt}; waiting for the payout run to start`,
        unprovable: false,
      };
    }
    const last = run.startedAt ? ` (last recorded start ${run.startedAt})` : '';
    return {
      status: 'fail',
      detail: `sent the payout request at ${dispatchedAt}, but the payout run never started${last}`,
      unprovable: false,
    };
  }

  if (run.finishedAt && run.outcome === 'error') {
    const why = run.detail ? `: ${shortDetail(run.detail)}` : '';
    return {
      status: 'fail',
      detail: `payout run started at ${run.startedAt} but stopped with an error${why}`,
      unprovable: false,
    };
  }
  if (run.finishedAt && run.outcome === 'ok') {
    return {
      status: 'ok',
      detail: `payout run started at ${run.startedAt} and finished at ${run.finishedAt}`,
      unprovable: false,
    };
  }
  if (now - startedMs < PAYOUT_RUN_FINISH_GRACE_MS) {
    return {
      status: 'ok',
      detail: `payout run started at ${run.startedAt} and is still running`,
      unprovable: false,
    };
  }
  return {
    status: 'fail',
    detail: `payout run started at ${run.startedAt} but never recorded finishing`,
    unprovable: false,
  };
}
