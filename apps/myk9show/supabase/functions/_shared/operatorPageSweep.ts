// cron-health-check's page sweep (MYK9-2402, plan step 2). Deno-free; the cron wires the
// due-list read and the page-operator call.
//
// Every run, public.operator_pages_due() lists the due work, oldest first, at most
// DUE_LIMIT rows: a page retry (pending or failed, or paged with a device still owed a
// retry, under five attempts) or the one reminder (paged 30 minutes ago, not reminded).
// The due rule lives in SQL (private.operator_page_is_due), so settled rows never fill the
// batch, and rows another worker holds a live lease on are left out.
//
// The sweep calls page-operator for each row, SWEEP_CONCURRENCY at a time, and starts no
// call after SWEEP_BUDGET_MS; calls still running then are aborted. page-operator claims a
// 60-second lease before it sends and writes its result only with that lease, so an
// aborted call, an overlapping sweep or the insert trigger's own call is harmless: the
// row stays due, and the next sweep picks it up.

export const DUE_LIMIT = 50;
export const SWEEP_CONCURRENCY = 5;
export const SWEEP_BUDGET_MS = 40_000;

export type PageSweepMode = 'page' | 'reminder';

export interface DuePage {
  alert_id: string;
  mode: PageSweepMode;
}

export interface PageSweepDeps {
  listDue: (limit: number) => Promise<DuePage[] | { error: string }>;
  callPageOperator: (
    alertId: string,
    mode: PageSweepMode,
    signal: AbortSignal
  ) => Promise<{ ok: boolean }>;
  now: () => number;
  logError: (message: string) => void;
  /** Tests shorten the budget; production uses SWEEP_BUDGET_MS. */
  budgetMs?: number;
}

export interface PageSweepOutcome {
  retried: number;
  reminded: number;
  failedCalls: number;
  /** Due rows the budget left for the next sweep (not started, or aborted). */
  deferred: number;
  error?: string;
}

/** Never throws: a sweep failure is logged and the health snapshot still lands. */
export async function runOperatorPageSweep(deps: PageSweepDeps): Promise<PageSweepOutcome> {
  const outcome: PageSweepOutcome = { retried: 0, reminded: 0, failedCalls: 0, deferred: 0 };
  let due: DuePage[] | { error: string };
  try {
    due = await deps.listDue(DUE_LIMIT);
  } catch (err) {
    due = { error: err instanceof Error ? err.message : String(err) };
  }
  if (!Array.isArray(due)) {
    deps.logError(`Operator page sweep could not read due pages: ${due.error}`);
    return { ...outcome, error: due.error };
  }

  const budgetMs = deps.budgetMs ?? SWEEP_BUDGET_MS;
  const deadline = deps.now() + budgetMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  let next = 0;

  const worker = async () => {
    for (let item = due[next++]; item; item = due[next++]) {
      if (controller.signal.aborted || deps.now() >= deadline) {
        outcome.deferred += 1;
        continue;
      }
      const { alert_id: id, mode } = item;
      try {
        const { ok } = await deps.callPageOperator(id, mode, controller.signal);
        if (mode === 'page') outcome.retried += 1;
        else outcome.reminded += 1;
        if (!ok) outcome.failedCalls += 1;
      } catch (err) {
        if (controller.signal.aborted) {
          outcome.deferred += 1;
        } else {
          outcome.failedCalls += 1;
          deps.logError(`page-operator ${mode} call failed for ${id}: ${String(err)}`);
        }
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(SWEEP_CONCURRENCY, due.length) }, worker));
  } finally {
    clearTimeout(timer);
  }
  return outcome;
}
