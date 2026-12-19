/**
 * Request budgets (MYK9-3228): count the Supabase requests a browser makes in a
 * workflow window and compare them to a written budget.
 *
 * Pure functions only. The Playwright spec feeds these from CDP network events,
 * so the counting and the budget check are unit-tested without a browser.
 * Browser preflights (OPTIONS) are counted apart from API requests: they are not
 * handled by PostgREST, but they do cost a round trip through the gateway.
 */

export type RequestKind = 'api' | 'preflight' | 'auth' | 'functions' | 'storage' | 'other';

export interface RequestEvent {
  method: string;
  url: string;
  /** Phase (workflow window) the request started in. */
  phase: string;
  /** Milliseconds since the phase began. */
  atMs?: number;
}

export interface PhaseSummary {
  phase: string;
  api: number;
  preflight: number;
  auth: number;
  functions: number;
  storage: number;
  /** API requests per endpoint: `GET /rest/v1/dogs` or `RPC replication_changes_since`. */
  endpoints: Record<string, number>;
}

export interface WorkflowBudget {
  /** Most API requests allowed in the window. */
  maxApi: number;
  /** Optional cap per endpoint key (see PhaseSummary.endpoints). */
  maxPerEndpoint?: Record<string, number>;
  /** Where the budget should end up (owner target); the ceiling ratchets down toward it. */
  targetApi?: number;
}

export type BudgetFile = Record<string, WorkflowBudget>;

export function classifyRequest(method: string, rawUrl: string): RequestKind {
  let path: string;
  try {
    path = new URL(rawUrl).pathname;
  } catch {
    return 'other';
  }
  const isSupabase =
    path.startsWith('/rest/v1/') ||
    path.startsWith('/auth/v1/') ||
    path.startsWith('/functions/v1/') ||
    path.startsWith('/storage/v1/');
  if (!isSupabase) return 'other';
  if (method.toUpperCase() === 'OPTIONS') return 'preflight';
  if (path.startsWith('/auth/v1/')) return 'auth';
  if (path.startsWith('/functions/v1/')) return 'functions';
  if (path.startsWith('/storage/v1/')) return 'storage';
  return 'api';
}

export function endpointKey(method: string, rawUrl: string): string {
  const path = new URL(rawUrl).pathname;
  const rpc = /^\/rest\/v1\/rpc\/(.+)$/.exec(path);
  return rpc ? `RPC ${rpc[1]}` : `${method.toUpperCase()} ${path}`;
}

export function summarizePhase(phase: string, events: RequestEvent[]): PhaseSummary {
  const summary: PhaseSummary = {
    phase,
    api: 0,
    preflight: 0,
    auth: 0,
    functions: 0,
    storage: 0,
    endpoints: {},
  };
  for (const event of events) {
    if (event.phase !== phase) continue;
    const kind = classifyRequest(event.method, event.url);
    if (kind === 'other') continue;
    summary[kind] += 1;
    if (kind === 'api') {
      const key = endpointKey(event.method, event.url);
      summary.endpoints[key] = (summary.endpoints[key] ?? 0) + 1;
    }
  }
  return summary;
}

export function evaluateBudget(
  summary: PhaseSummary,
  budget: WorkflowBudget | undefined
): string[] {
  if (!budget)
    return [`${summary.phase}: no budget written (measured ${summary.api} API requests)`];
  const problems: string[] = [];
  if (summary.api > budget.maxApi) {
    problems.push(`${summary.phase}: ${summary.api} API requests, budget ${budget.maxApi}`);
  }
  for (const [key, max] of Object.entries(budget.maxPerEndpoint ?? {})) {
    const count = summary.endpoints[key] ?? 0;
    if (count > max) problems.push(`${summary.phase}: ${key} ${count} times, budget ${max}`);
  }
  return problems;
}

/** Budgets with headroom over a measurement: round up 25%, at least 3 spare. */
export function suggestBudget(summary: PhaseSummary): WorkflowBudget {
  return { maxApi: Math.max(summary.api + 3, Math.ceil(summary.api * 1.25)) };
}
