/**
 * Derivations for the redesigned System Health board: per-check run history,
 * the counts every badge and tab reads, and the plain-language verdict.
 *
 * INTENT: everything here is DERIVED from one array of snapshots and nothing is
 * stored twice. The redesign exists because the production dashboard showed 12,
 * 10 and 3 for the same queue — three counts, three sources, all sincere. A
 * badge that can disagree with the list it labels is the bug, so the row status,
 * the strip, the tab counts and the verdict chips must all come from here.
 *
 * The verdict additionally reads an AlertSummary. That is not a second source
 * for the same fact — unresolved operator alerts are a DIFFERENT fact, and the
 * counts on this page still come from the one snapshot array. What the fold
 * removes is the board answering "is anything wrong?" out of one system while
 * the other showed unresolved errors two columns away.
 *
 * Side-effect free and `now`-injected, like systemHealthSelectors.
 */
import type {
  CheckStatus,
  HealthCheck,
  SystemHealthSnapshot,
  CheckVerification,
} from './systemHealthTypes';
import type { AlertSummary } from './operatorAlertsSelectors';
import { healthCheckStaleAfterMs } from '../../../supabase/functions/_shared/healthCheckCadence';
import { isStale } from './systemHealthSelectors';

/** How many runs the history strip draws. */
export const HISTORY_STRIP_LENGTH = 12;

/** One run of one check, as drawn by a single bar in the strip. */
export interface CheckRun {
  status: CheckStatus;
  at: string;
}

/** A check plus everything the expanded row and the strip need. */
export interface CheckWithHistory extends HealthCheck {
  /**
   * Up to `HISTORY_STRIP_LENGTH` runs, OLDEST FIRST — the order the strip draws
   * left to right. Reversed here, at the boundary, precisely so no component has
   * to know which way the query sorted.
   */
  history: CheckRun[];
  /** Most recent `ok` run, or null if this check has never passed in-window. */
  lastPassedAt: string | null;
}

/** The three buckets the verdict chips and filter tabs count. */
export interface CheckSummary {
  failing: number;
  /** Amber: cannot-prove plus proven-degraded. One bucket, two words. */
  unverified: number;
  passing: number;
  total: number;
}

export type CheckFilter = 'all' | 'fail' | 'warn' | 'ok';

/**
 * The word shown on a row's badge.
 *
 * "Unverified" is not a softer "Fail" — it means the check cannot prove anything
 * either way. Applying it to a check that *did* prove a degradation would be a
 * lie, which is why amber splits on `verification` rather than all reading the
 * design's single amber word.
 */
export function statusLabel(status: CheckStatus, verification: CheckVerification): string {
  switch (status) {
    case 'ok':
      return 'OK';
    case 'fail':
      return 'Fail';
    case 'warn':
      return verification === 'unprovable' ? 'Unverified' : 'Needs a look';
    default:
      return 'Unknown';
  }
}

/** Newest-first snapshots in, per-check history out. */
export function buildCheckHistories(
  snapshots: SystemHealthSnapshot[],
  limit: number = HISTORY_STRIP_LENGTH,
  now?: number
): CheckWithHistory[] {
  const latest = snapshots[0];
  if (!latest) return [];

  // Oldest first, capped — the strip's drawing order.
  const window = snapshots.slice(0, limit).reverse();

  const effectiveStatus = (check: HealthCheck): CheckStatus => {
    if (now === undefined) return check.status;
    if (check.checkedAt === null) return check.status === 'ok' ? 'fail' : check.status;
    return isStale(check.checkedAt, now, check.staleAfterMs ?? healthCheckStaleAfterMs(check.key))
      ? 'fail'
      : check.status;
  };

  return latest.checks.map(check => {
    const history: CheckRun[] = [];
    for (const snapshot of window) {
      const match = snapshot.checks.find(c => c.key === check.key);
      // A check absent from an older snapshot simply has no bar for that run —
      // do not invent an `unknown` bar, which would read as a failed run.
      if (match)
        history.push({
          status: effectiveStatus(match),
          at: match.checkedAt ?? snapshot.createdAt,
        });
    }

    let lastPassedAt: string | null = null;
    for (let i = window.length - 1; i >= 0; i -= 1) {
      const match = window[i].checks.find(c => c.key === check.key);
      if (match?.status === 'ok') {
        lastPassedAt = match.checkedAt ?? window[i].createdAt;
        break;
      }
    }

    return { ...check, status: effectiveStatus(check), history, lastPassedAt };
  });
}

/** Counts for the verdict chips and the filter tabs. One source, four readers. */
export function summarizeChecks(checks: Pick<HealthCheck, 'status'>[]): CheckSummary {
  const summary: CheckSummary = { failing: 0, unverified: 0, passing: 0, total: checks.length };
  for (const check of checks) {
    if (check.status === 'fail') summary.failing += 1;
    else if (check.status === 'ok') summary.passing += 1;
    // `unknown` is a malformed writer, not a pass. It sits in amber with the
    // rest of "something here is not right" rather than quietly counting green.
    else summary.unverified += 1;
  }
  return summary;
}

/** The dashboard's "Checks passing" fraction, and the checks it leaves out. */
export interface CheckFraction {
  passing: number;
  /** Checks that could be judged: every check except an unprovable one that is not failing. */
  total: number;
  /** Checks the runner cannot verify from where it runs, and so cannot say passed or failed. */
  cannotVerify: number;
}

/**
 * "Checks passing N/M". A check the runner cannot verify (`unprovable`) can
 * never read better than Unverified, so counting it against the total would
 * show a standing shortfall with nothing failing (payout_cron, MYK9-2538). It
 * is left out of both sides and reported on its own. An unprovable check that
 * IS failing stays in the fraction: leaving a failure out would be the false
 * green this board exists to prevent. System health's tabs keep using
 * `summarizeChecks`, which counts every check.
 */
export function summarizeCheckFraction(
  checks: Pick<HealthCheck, 'status' | 'verification'>[]
): CheckFraction {
  const fraction: CheckFraction = { passing: 0, total: 0, cannotVerify: 0 };
  for (const check of checks) {
    if (check.verification === 'unprovable' && check.status !== 'fail') {
      fraction.cannotVerify += 1;
      continue;
    }
    fraction.total += 1;
    if (check.status === 'ok') fraction.passing += 1;
  }
  return fraction;
}

/** Apply a filter tab. `warn` is the amber bucket, so it catches `unknown` too. */
export function filterChecks<T extends Pick<HealthCheck, 'status'>>(
  checks: T[],
  filter: CheckFilter
): T[] {
  if (filter === 'all') return checks;
  if (filter === 'fail') return checks.filter(c => c.status === 'fail');
  if (filter === 'ok') return checks.filter(c => c.status === 'ok');
  return checks.filter(c => c.status !== 'fail' && c.status !== 'ok');
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];

function count(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/**
 * The verdict band's headline. Leads with the answer in plain language, because
 * the page's whole job is to save the admin from working it out from a list.
 */
export function verdictHeadline(
  summary: CheckSummary,
  isStale: boolean,
  isEmpty: boolean,
  alerts?: AlertSummary | null,
  openRefunds?: number | null
): string {
  if (isEmpty) return 'No health run has ever been recorded';
  if (isStale) return 'These results are too old to answer “is it broken now?”';
  // A fresh run that recorded ZERO checks is not health, it is silence. The
  // snapshot table's CHECK allows an empty array, and deriveEffectiveStatus only
  // treats a MISSING snapshot as empty — so without this branch the page would
  // say "Everything's running" directly above "No checks have been recorded".
  if (summary.total === 0) return 'The last run recorded no checks at all';
  if (summary.failing === 1) return 'One check is failing';
  if (summary.failing > 1) return `${count(summary.failing)} checks are failing`;
  // An unresolved error-severity alert is a problem the platform already saw.
  // It outranks the unproven case because it is a concrete event rather than a
  // coverage gap, and it must not sit under an all-clear — that false green is
  // the exact failure this board exists to prevent.
  const needingReview = alerts?.needingReview ?? 0;
  if (needingReview > 0) {
    return `Nothing is failing, but ${needingReview} error alert${needingReview === 1 ? ' needs' : 's need'} review`;
  }
  // A waiting refund's alert is left out of the alert list (the refund count
  // stands for it), so the count must hold the all-clear back here instead.
  if (openRefunds && openRefunds > 0) {
    return `Nothing is failing, but ${openRefundRequests(openRefunds)}`;
  }
  if (summary.unverified > 0) return 'Nothing is failing, but not everything is proven';
  // `null` means the alerts query has not answered — deliberately distinct from
  // `undefined`, which means this caller does not weigh alerts at all. Unknown
  // must not collapse into an all-clear. The costly case is a refetch failing
  // AFTER error alerts were on screen: the board would drop from "2 alerts need
  // review" back to "Everything's running", which an admin reads as the alerts
  // having been resolved. A network blip must not look like good news.
  if (alerts === null) return 'Nothing is failing, but the alerts list is unavailable';
  return "Everything's running";
}

/** The sentence under the headline — states the connection, not just the count. */
/**
 * The alerts half of the explanation. Empty when the count is zero, and when it
 * is `null` — an unanswered alerts query (loading or failed) must produce no
 * claim at all rather than a number the board cannot back.
 */
function alertClause(alerts?: AlertSummary | null, leftOut = 0): string {
  const n = alerts?.unresolved ?? 0;
  if (n === 0) return '';
  if (leftOut > 0) return ` ${unresolvedNotCounting(n, leftOut)}. See Unresolved alerts.`;
  return ` ${n} operator alert${n === 1 ? ' is' : 's are'} unresolved — see Unresolved alerts.`;
}

/**
 * Says why this board's alert count can be lower than the dashboard's Open
 * alerts: an alert about a waiting refund request is counted as that request.
 * `n` may be zero; `leftOut` is how many unresolved alerts were left out.
 */
export function unresolvedNotCounting(n: number, leftOut: number): string {
  const head =
    n === 0
      ? 'No operator alerts are unresolved'
      : `${n} operator alert${n === 1 ? ' is' : 's are'} unresolved`;
  const shown = `${leftOut} shown as ${leftOut === 1 ? 'an open refund request' : 'open refund requests'}`;
  return `${head}, not counting ${shown}`;
}

/**
 * "Open", like the count card beside it, not "waiting for your approval": the
 * queue also holds requests already approved that Stripe has not confirmed.
 */
function openRefundRequests(n: number): string {
  return `${n} refund request${n === 1 ? ' is' : 's are'} open`;
}

export function verdictExplanation(
  summary: CheckSummary,
  isStale: boolean,
  isEmpty: boolean,
  alerts?: AlertSummary | null,
  openRefunds?: number | null,
  /** Unresolved alerts left out of `alerts` because an open refund request stands for them. */
  leftOutAlerts = 0
) {
  const refunds = openRefunds && openRefunds > 0 ? ` ${openRefundRequests(openRefunds)}.` : '';
  return `${checksExplanation(summary, isStale, isEmpty)}${alertClause(alerts, leftOutAlerts)}${refunds}`;
}

/** The checks half — unchanged by the alerts fold. */
function checksExplanation(summary: CheckSummary, isStale: boolean, isEmpty: boolean) {
  if (isEmpty) {
    return 'The nightly runner has never written a snapshot. Until it does, this page cannot tell you anything about the platform.';
  }
  if (isStale) {
    return 'The last run is older than the window it covers, so a failure since then would not appear here. Re-run the checks before trusting anything below.';
  }
  if (summary.total === 0) {
    return 'The runner wrote a snapshot but it contained no checks — the run completed without evaluating anything, which tells you nothing about the platform.';
  }
  if (summary.failing > 0) {
    const rest =
      summary.unverified > 0
        ? ` ${count(summary.unverified)} more cannot prove either way.`
        : ' Everything else passed.';
    return `Start with the failing checks below — each one carries what it saw and what to do about it.${rest}`;
  }
  if (summary.unverified > 0) {
    return `${count(summary.unverified)} of ${summary.total} checks cannot confirm success — see Coverage for what that leaves unwatched.`;
  }
  return `All ${summary.total} checks passed on the last run.`;
}
