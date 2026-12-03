// MYK9-2402 PR2a: a ringside scoring-conflict storm during a live show pages the owner.
// Deno-free and side-effect free like scaleLimitsAlert.ts; cron-health-check supplies the
// readers and the alert sender. Plan: docs/plan-operator-phone-alerts.md ("Proposed shape" 3).
//
// One platform-level urgent row per show-local day (no show: a storm is not one show's problem).
// It pages through the existing insert trigger and page-operator worker, so this file sends nothing.
// Owner decision (2026-12-03, MYK9-2402): one page per show day, resolved by hand. The key carries
// the date, a row of any state for that date blocks a second page, and /admin/health shows the live
// numbers after the first page. No auto-resolve, no cooldown. Overlapping runs are settled by the
// (source, dedupe_key) partial unique index, which turns the second insert into a dedupe hit.
// The row carries no `live_subject`: the screen has no "open it" target for a platform-wide condition.

import { calendarDateInTimeZone, resolveShowTimeZone } from './showTimeZone.ts';
import type { SnapshotCheck } from './systemHealthChecks.ts';

export const RINGSIDE_CONFLICTS_CHECK_KEY = 'ringside_conflicts';
export const RINGSIDE_ALERT_SOURCE = 'ringside-conflicts';
export const RINGSIDE_ALERT_DEDUPE_PREFIX = 'ringside-conflicts';
export const RINGSIDE_ALERT_SUBJECT_PREFIX = '[myK9Show show day]';

/** One key per show-local day. */
export function ringsideAlertDedupeKey(showDate: string): string {
  return `${RINGSIDE_ALERT_DEDUPE_PREFIX}:${showDate}`;
}

export interface RingsideAlertDeps {
  /** True when ANY operator_alerts row (resolved or not) exists for this source and dedupe key. */
  alertExists: (source: string, dedupeKey: string) => Promise<boolean | { error: string }>;
  /** The show-local date (YYYY-MM-DD) of a trial live today, or null when none is. */
  liveShowDateToday: () => Promise<string | null | { error: string }>;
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
}

export type RingsideAlertOutcome =
  | { status: 'no_check' }
  | { status: 'raised' }
  | { status: 'no_show_day' }
  | { status: 'already_paged' }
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
 * today, and returns its date (which is today in that trial's own zone), or null at the end. An error when a page fails or the candidates outgrow the page limit. */
export async function liveTrialDateToday(
  fetchPage: TrialPageFetcher,
  nowMs: number
): Promise<string | null | { error: string }> {
  for (let page = 0; page < TRIAL_PAGE_LIMIT; page++) {
    const from = page * TRIAL_PAGE_SIZE;
    const { data, error } = await fetchPage(from, from + TRIAL_PAGE_SIZE - 1);
    if (error) return { error: error.message };
    const rows = (data ?? []) as TrialDayRow[];
    const live = rows.find(row => isLiveTrialToday(row, nowMs));
    if (live) return live.date;
    if (rows.length < TRIAL_PAGE_SIZE) return null;
  }
  return { error: 'more candidate trials than were read' };
}

/** HTML-escape a value that came from a probe. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
}

/**
 * React to this run's ringside_conflicts check. Over its threshold (`fail`) while a trial is live
 * today: raise the urgent row for that show-local day unless a row for it already exists, resolved
 * or not. Anything else leaves things alone; the owner resolves the row by hand.
 * Never throws: the health snapshot must not fail because this did.
 */
export async function runRingsideConflictAlert(
  checks: readonly SnapshotCheck[],
  deps: RingsideAlertDeps
): Promise<RingsideAlertOutcome> {
  try {
    const check = checks.find(c => c.key === RINGSIDE_CONFLICTS_CHECK_KEY);
    if (!check) return { status: 'no_check' };

    if (check.status !== 'fail') return { status: 'steady' };

    const showDate = await deps.liveShowDateToday();
    if (showDate !== null && typeof showDate === 'object') {
      return { status: 'error', message: showDate.error };
    }
    if (showDate === null) return { status: 'no_show_day' };

    const dedupeKey = ringsideAlertDedupeKey(showDate);
    const exists = await deps.alertExists(RINGSIDE_ALERT_SOURCE, dedupeKey);
    if (typeof exists === 'object') return { status: 'error', message: exists.error };
    if (exists) return { status: 'already_paged' };

    const { insertOutcome } = await deps.raiseAlert(
      'Scoring conflicts during a live show',
      `<p>Ringside scoring conflicts are over the alert threshold while a show is on today.</p><p>${escapeHtml(check.detail)}</p><p>Open /admin/health for the live numbers.</p>`,
      {
        severity: 'error',
        source: RINGSIDE_ALERT_SOURCE,
        dedupeKey,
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
    return insertOutcome === 'deduped' ? { status: 'already_paged' } : { status: 'raised' };
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}
