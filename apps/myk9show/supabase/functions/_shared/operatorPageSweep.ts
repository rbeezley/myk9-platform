// cron-health-check's page sweep (MYK9-2402, plan step 2). Deno-free; the cron wires the
// row read and the page-operator call.
//
// Every five minutes, over open urgent operator_alerts rows:
//   - retry: a row still `pending` or `failed` goes back to page-operator, until it has
//     had MAX_PAGE_ATTEMPTS attempts. A push outage delays the page instead of losing it.
//     So does a `paged` row whose page_detail still holds a retryable endpoint: one device
//     took the page and another is still owed it (retries are per device). page-operator
//     then sends to that endpoint only, never to one that accepted.
//     A `pending` row younger than PENDING_GRACE_MS is left to the insert trigger's own
//     call, so the trigger and the sweep do not page the same row twice.
//   - remind: one reminder when a `paged` row is still open REMINDER_AFTER_MS after
//     paged_at and reminded_at is null.
// Resolving the alert stops both: resolved rows are never read.
//
// page-operator re-checks all of this and claims the row before it sends, so an
// overlapping sweep is harmless.

export const MAX_PAGE_ATTEMPTS = 5;
export const REMINDER_AFTER_MS = 30 * 60_000;
export const PENDING_GRACE_MS = 2 * 60_000;

/** The columns the sweep reads, for open urgent rows only. */
export const OPEN_URGENT_ALERT_COLUMNS =
  'id, created_at, page_state, page_attempts, paged_at, reminded_at, resolved_at, page_detail';

export interface OpenUrgentAlert {
  id: string;
  created_at: string;
  page_state: string | null;
  page_attempts: number | null;
  paged_at: string | null;
  reminded_at: string | null;
  resolved_at: string | null;
  page_detail?: unknown;
}

/** True when page-operator's page_detail records an endpoint still owed a retry. */
export function hasRetryableEndpoint(detail: unknown): boolean {
  const endpoints = (detail as { endpoints?: unknown } | null)?.endpoints;
  if (!endpoints || typeof endpoints !== 'object' || Array.isArray(endpoints)) return false;
  return Object.values(endpoints as Record<string, unknown>).some(
    outcome => (outcome as { status?: unknown } | null)?.status === 'retryable'
  );
}

export interface PageSweepPlan {
  retry: string[];
  remind: string[];
}

export function planPageSweep(rows: readonly OpenUrgentAlert[], now: number): PageSweepPlan {
  const retry: string[] = [];
  const remind: string[] = [];
  for (const row of rows) {
    if (row.resolved_at) continue;
    const attempts = row.page_attempts ?? 0;
    const attemptsLeft = attempts < MAX_PAGE_ATTEMPTS;
    if (
      attemptsLeft &&
      (row.page_state === 'failed' ||
        (row.page_state === 'pending' && now - Date.parse(row.created_at) >= PENDING_GRACE_MS) ||
        (row.page_state === 'paged' && hasRetryableEndpoint(row.page_detail)))
    ) {
      retry.push(row.id);
    }
    if (
      row.page_state === 'paged' &&
      row.paged_at &&
      !row.reminded_at &&
      now - Date.parse(row.paged_at) >= REMINDER_AFTER_MS
    ) {
      remind.push(row.id);
    }
  }
  return { retry, remind };
}

export interface PageSweepDeps {
  listOpenUrgent: () => Promise<OpenUrgentAlert[] | { error: string }>;
  callPageOperator: (alertId: string, mode: 'page' | 'reminder') => Promise<{ ok: boolean }>;
  now: () => number;
  logError: (message: string) => void;
}

export interface PageSweepOutcome {
  retried: number;
  reminded: number;
  failedCalls: number;
  error?: string;
}

/** Never throws: a sweep failure is logged and the health snapshot still lands. */
export async function runOperatorPageSweep(deps: PageSweepDeps): Promise<PageSweepOutcome> {
  let rows: OpenUrgentAlert[] | { error: string };
  try {
    rows = await deps.listOpenUrgent();
  } catch (err) {
    rows = { error: err instanceof Error ? err.message : String(err) };
  }
  if (!Array.isArray(rows)) {
    deps.logError(`Operator page sweep could not read alerts: ${rows.error}`);
    return { retried: 0, reminded: 0, failedCalls: 0, error: rows.error };
  }

  const plan = planPageSweep(rows, deps.now());
  let failedCalls = 0;
  const call = async (id: string, mode: 'page' | 'reminder') => {
    try {
      const { ok } = await deps.callPageOperator(id, mode);
      if (!ok) failedCalls += 1;
    } catch (err) {
      failedCalls += 1;
      deps.logError(`page-operator ${mode} call failed for ${id}: ${String(err)}`);
    }
  };
  for (const id of plan.retry) await call(id, 'page');
  for (const id of plan.remind) await call(id, 'reminder');
  return { retried: plan.retry.length, reminded: plan.remind.length, failedCalls };
}
