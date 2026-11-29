/**
 * MYK9-1957: the nightly Stripe reconciliation's last result, as a health check.
 *
 * cron-stripe-reconcile stores one result a night (private.stripe_reconciliation_status);
 * cron-health-check reads it on every run through stripe_reconciliation_last_result(), so
 * every snapshot carries it and the other checks are never hidden behind a
 * reconciliation-only snapshot.
 *
 *   ok    counts compared, no differences
 *   warn  differences found (each has its own operator alert), or the first run is not due
 *   fail  Stripe could not be read; an alert for a difference was not saved; the result
 *         is more than 26 hours old; or no result
 *         exists once the first run is due (the schedule's first 03:30 UTC plus 26 hours)
 *
 * Deno-free and side-effect free, like its systemHealthChecks.ts siblings.
 */

import type { SnapshotCheck } from './systemHealthChecks.ts';

export const STRIPE_RECONCILIATION_KEY = 'stripe_reconciliation';
const LABEL = 'Nightly Stripe check';
/** Must match the cron.schedule in 20261129033100_myk9_1957_stripe_nightly_reconcile.sql. */
export const STRIPE_RECONCILE_UTC_HOUR = 3;
export const STRIPE_RECONCILE_UTC_MINUTE = 30;
export const STRIPE_RECONCILIATION_STALE_AFTER_MS = 26 * 60 * 60 * 1000;

/** The first 03:30 UTC strictly after `scheduledAtMs`. */
export function firstScheduledRunMs(scheduledAtMs: number): number {
  const d = new Date(scheduledAtMs);
  const sameDay = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    STRIPE_RECONCILE_UTC_HOUR,
    STRIPE_RECONCILE_UTC_MINUTE
  );
  return sameDay > scheduledAtMs ? sameDay : sameDay + 24 * 60 * 60 * 1000;
}

function parseMs(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function countsLine(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const [charges, refunds, transfers, disputes] = [
    count(c.charges),
    count(c.refunds),
    count(c.transfers),
    count(c.disputes),
  ];
  if (charges === null || refunds === null || transfers === null || disputes === null) return null;
  return `${plural(charges, 'charge')}, ${plural(refunds, 'refund')}, ${plural(transfers, 'transfer')}, ${plural(disputes, 'dispute')} compared`;
}

/**
 * `raw` is what stripe_reconciliation_last_result() returned ({ scheduled_at, finished_at,
 * result }), `{ error }` when the read failed, or undefined when the runner did not read it.
 */
export function stripeReconciliationCheck(
  raw: unknown,
  checkedAt: string,
  now: number
): SnapshotCheck {
  const base = { key: STRIPE_RECONCILIATION_KEY, label: LABEL, checked_at: checkedAt };

  if (!raw || typeof raw !== 'object') {
    return { ...base, status: 'fail', detail: 'the last Stripe check result was not reported' };
  }
  const facts = raw as Record<string, unknown>;
  if (typeof facts.error === 'string') {
    return {
      ...base,
      status: 'fail',
      detail: `could not read the last Stripe check: ${facts.error}`,
    };
  }

  const result =
    facts.result && typeof facts.result === 'object'
      ? (facts.result as Record<string, unknown>)
      : null;
  const finishedMs = parseMs(facts.finished_at);

  if (!result || finishedMs === null) {
    const scheduledMs = parseMs(facts.scheduled_at);
    if (scheduledMs !== null) {
      const dueMs = firstScheduledRunMs(scheduledMs) + STRIPE_RECONCILIATION_STALE_AFTER_MS;
      if (now < dueMs) {
        return {
          ...base,
          status: 'warn',
          detail: `first run not due yet (a result is expected by ${new Date(dueMs).toISOString()})`,
          verification: 'unprovable',
        };
      }
    }
    return { ...base, status: 'fail', detail: 'the nightly Stripe check has never run' };
  }

  const finishedAt = new Date(finishedMs).toISOString();
  if (now - finishedMs > STRIPE_RECONCILIATION_STALE_AFTER_MS) {
    return {
      ...base,
      status: 'fail',
      detail: `did not run last night (last result ${finishedAt})`,
    };
  }

  const modeNote = typeof result.mode === 'string' ? `, ${result.mode} mode` : '';
  const when = ` (${finishedAt}${modeNote})`;
  if (result.status === 'fail') {
    const reason = typeof result.error === 'string' ? `: ${result.error}` : '';
    return { ...base, status: 'fail', detail: `Stripe could not be read${reason}${when}` };
  }

  // The differences were found but their alerts were not saved: nobody would hear of them.
  const notSaved = count(result.alerts_not_saved) ?? 0;
  if (notSaved > 0) {
    return {
      ...base,
      status: 'fail',
      detail: `${plural(notSaved, 'alert')} for differences could not be saved; check the function logs${when}`,
      delta_value: notSaved,
    };
  }

  const compared = countsLine(result.counts);
  const differences = count(result.differences);
  if ((result.status !== 'ok' && result.status !== 'warn') || !compared || differences === null) {
    return { ...base, status: 'fail', detail: `the last Stripe check result is unreadable${when}` };
  }
  if (result.status === 'warn' || differences > 0) {
    return {
      ...base,
      status: 'warn',
      detail: `${compared}, ${plural(differences, 'difference')}; each has an open alert${when}`,
      delta_value: differences,
    };
  }
  return {
    ...base,
    status: 'ok',
    detail: `${compared}, 0 differences${when}`,
    delta_value: 0,
  };
}
