// MYK9-2402 PR2a: a ringside scoring-conflict storm during a live show pages the owner.
// Deno-free and side-effect free like scaleLimitsAlert.ts; cron-health-check supplies the
// readers and the alert sender. Plan: docs/plan-operator-phone-alerts.md ("Proposed shape" 3).
//
// One platform-level urgent row (no show: a storm is not one show's problem). It pages
// through the existing insert trigger and page-operator worker, so this file sends nothing.
// The row closes itself when the check falls back under its threshold (MYK9-2540), so the
// owner never has to press Resolve. It carries no `live_subject`: the screen has no
// "open it" target for a platform-wide condition.

import { calendarDateInTimeZone, resolveShowTimeZone } from './showTimeZone.ts';
import type { SnapshotCheck } from './systemHealthChecks.ts';

export const RINGSIDE_CONFLICTS_CHECK_KEY = 'ringside_conflicts';
export const RINGSIDE_ALERT_SOURCE = 'ringside-conflicts';
export const RINGSIDE_ALERT_DEDUPE_KEY = 'ringside-conflicts';
export const RINGSIDE_ALERT_SUBJECT_PREFIX = '[myK9Show show day]';

/** No new page within this long of the last row for this storm, resolved or not, so an operator
 * pressing Resolve mid-storm is not re-paged by the next failing window (same rule as PR2b). */
export const RINGSIDE_ALERT_COOLDOWN_MS = 30 * 60 * 1000;

export interface RingsideAlertDeps {
  /** Clock, for the cooldown. Defaults to Date.now. */
  now?: () => number;
  /** `created_at` (ISO) of the newest operator_alerts row for this source and dedupe key,
   * resolved or not; null when there is none. */
  lastAlertCreatedAt: (
    source: string,
    dedupeKey: string
  ) => Promise<string | null | { error: string }>;
  /** True when a trial is live today in its own time zone (see `isLiveTrialToday`). */
  hasShowDayToday: () => Promise<boolean | { error: string }>;
  /** Writes the urgent row. A repeat of the same open row is a benign dedupe hit. */
  raiseAlert: (
    subject: string,
    html: string,
    opts: {
      severity: 'error';
      source: string;
      dedupeKey: string;
      detail: Record<string, unknown>;
      subjectPrefix: string;
      urgent: true;
      pageKind: 'ringside_conflicts';
      skipEmailOnDuplicate: true;
    }
  ) => Promise<{ insertOutcome: 'inserted' | 'deduped' | 'insert_failed' }>;
  /** Closes the open row; returns how many it closed. */
  resolveAlert: (source: string, dedupeKey: string, note: string) => Promise<number>;
}

export type RingsideAlertOutcome =
  | { status: 'no_check' }
  | { status: 'raised' }
  | { status: 'no_show_day' }
  | { status: 'cooling_down' }
  | { status: 'resolved'; count: number }
  | { status: 'steady' }
  | { status: 'error'; message: string };

export interface TrialDayRow {
  /** `trials.date`, YYYY-MM-DD. */
  date: string;
  /** IANA zone the trial runs in. */
  timezone: string | null;
  status: string | null;
}

/** A trial is live today when its date is today in its OWN zone and it is still on:
 * upcoming or in progress, never cancelled or completed. */
export function isLiveTrialToday(trial: TrialDayRow, nowMs: number): boolean {
  if (trial.status !== 'upcoming' && trial.status !== 'in_progress') return false;
  // Same zone rule as entry close: a missing or unknown zone is the show default.
  return (
    trial.date === calendarDateInTimeZone(new Date(nowMs), resolveShowTimeZone(trial.timezone))
  );
}

/** One page of candidate trials, rows `from`..`to` inclusive, as PostgREST `.range()` returns. */
export type TrialPageFetcher = (
  from: number,
  to: number
) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

const TRIAL_PAGE_SIZE = 1000;
const TRIAL_PAGE_LIMIT = 50;

/** Pages through the candidate trials (a response is capped at 1000 rows) until one is live
 * today, or the end. An error when a page fails or the candidates outgrow the page limit. */
export async function anyLiveTrialToday(
  fetchPage: TrialPageFetcher,
  nowMs: number
): Promise<boolean | { error: string }> {
  for (let page = 0; page < TRIAL_PAGE_LIMIT; page++) {
    const from = page * TRIAL_PAGE_SIZE;
    const { data, error } = await fetchPage(from, from + TRIAL_PAGE_SIZE - 1);
    if (error) return { error: error.message };
    const rows = (data ?? []) as TrialDayRow[];
    if (rows.some(row => isLiveTrialToday(row, nowMs))) return true;
    if (rows.length < TRIAL_PAGE_SIZE) return false;
  }
  return { error: 'more candidate trials than were read' };
}

/** HTML-escape a value that came from a probe. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
}

/**
 * React to this run's ringside_conflicts check. Over its threshold (`fail`) while a trial is
 * live today: raise the urgent row. Back under it (a MEASURED `ok` only: a baseline or
 * counter-reset `ok` proves nothing, and a `warn` leaves the row, so a storm dipping for one
 * window does not close it and re-page): resolve the row.
 * An unprovable result (the probe did not report the counter) neither raises nor resolves.
 * Never throws: the health snapshot must not fail because this did.
 */
export async function runRingsideConflictAlert(
  checks: readonly SnapshotCheck[],
  deps: RingsideAlertDeps
): Promise<RingsideAlertOutcome> {
  try {
    const check = checks.find(c => c.key === RINGSIDE_CONFLICTS_CHECK_KEY);
    if (!check) return { status: 'no_check' };

    if (check.status === 'warn') return { status: 'steady' };
    if (check.status !== 'fail') {
      if (check.verification === 'unprovable' || check.measured !== true) {
        return { status: 'steady' };
      }
      const count = await deps.resolveAlert(
        RINGSIDE_ALERT_SOURCE,
        RINGSIDE_ALERT_DEDUPE_KEY,
        'Ringside conflicts fell back under the alert threshold.'
      );
      return count > 0 ? { status: 'resolved', count } : { status: 'steady' };
    }

    const live = await deps.hasShowDayToday();
    if (typeof live === 'object') return { status: 'error', message: live.error };
    if (!live) return { status: 'no_show_day' };

    const last = await deps.lastAlertCreatedAt(RINGSIDE_ALERT_SOURCE, RINGSIDE_ALERT_DEDUPE_KEY);
    if (last !== null && typeof last === 'object') return { status: 'error', message: last.error };
    const nowMs = (deps.now ?? Date.now)();
    if (last !== null && nowMs - Date.parse(last) < RINGSIDE_ALERT_COOLDOWN_MS) {
      return { status: 'cooling_down' };
    }

    const { insertOutcome } = await deps.raiseAlert(
      'Scoring conflicts during a live show',
      `<p>Ringside scoring conflicts are over the alert threshold while a show is on today.</p><p>${escapeHtml(check.detail)}</p><p>Open /admin/health for the live numbers.</p>`,
      {
        severity: 'error',
        source: RINGSIDE_ALERT_SOURCE,
        dedupeKey: RINGSIDE_ALERT_DEDUPE_KEY,
        detail: {
          check_detail: check.detail,
          delta_value: check.delta_value ?? null,
          counter_value: check.counter_value ?? null,
        },
        subjectPrefix: RINGSIDE_ALERT_SUBJECT_PREFIX,
        urgent: true,
        pageKind: 'ringside_conflicts',
        skipEmailOnDuplicate: true,
      }
    );
    if (insertOutcome === 'insert_failed') {
      return { status: 'error', message: 'operator_alerts insert failed' };
    }
    return insertOutcome === 'deduped' ? { status: 'steady' } : { status: 'raised' };
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}
