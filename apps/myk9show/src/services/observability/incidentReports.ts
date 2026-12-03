import type { ShowDayProblemOutcome } from './showDayProblem';

/**
 * One incident's report to the operator (MYK9-2402): acknowledged only when the server took
 * it (`reported` or `already_open`). A refusal or error (a permission error from a previous
 * session's queue, a rate limit) is retried later while the problem persists: 5, then 15, then
 * 30 minutes after the failures, and then given up for this incident. The thirty-minute step
 * outlasts the server's one-row-per-key-per-30-minutes window.
 */
export const REPORT_RETRY_DELAYS_MS: readonly number[] = [5, 15, 30].map(m => m * 60 * 1000);

export interface IncidentReport {
  acknowledged: boolean;
  failures: number;
  nextAttemptAt: number;
  inFlight: boolean;
}

export function newIncidentReport(): IncidentReport {
  return { acknowledged: false, failures: 0, nextAttemptAt: 0, inFlight: false };
}

export function reportIsDue(report: IncidentReport, now: number): boolean {
  return (
    !report.acknowledged &&
    !report.inFlight &&
    report.failures <= REPORT_RETRY_DELAYS_MS.length &&
    now >= report.nextAttemptAt
  );
}

/** Send once if due, and record what the server said. Never throws. */
export async function attemptReport(
  report: IncidentReport,
  send: () => Promise<ShowDayProblemOutcome>,
  now: () => number = Date.now
): Promise<void> {
  if (!reportIsDue(report, now())) return;
  report.inFlight = true;
  let outcome: ShowDayProblemOutcome = 'error';
  try {
    outcome = await send();
  } catch {
    outcome = 'error';
  }
  report.inFlight = false;
  if (outcome === 'reported' || outcome === 'already_open') {
    report.acknowledged = true;
  } else if (outcome !== 'signed_out') {
    const delay = REPORT_RETRY_DELAYS_MS[report.failures];
    report.failures += 1;
    report.nextAttemptAt = now() + (delay ?? 0);
  }
}
