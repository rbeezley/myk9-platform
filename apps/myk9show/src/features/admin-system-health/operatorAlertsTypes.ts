/**
 * Types for the /admin/health board's unresolved-operator-alerts section.
 *
 * Mirrors `public.operator_alerts` (see the migration
 * `20260709130000_create_operator_alerts.sql`). Edge functions write rows via
 * `_shared/alertAdmin.ts`; this app only reads and resolves them.
 */

/** The three alert severities stored in `severity`. */
export type AlertSeverity = 'info' | 'warn' | 'error';

/** A normalized alert row. */
export interface OperatorAlert {
  id: string;
  createdAt: string;
  source: string;
  severity: AlertSeverity;
  title: string;
  /** Structured context (payment identifiers, amounts, etc.), or null. */
  detail: Record<string, unknown> | null;
  dedupeKey: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  /** The phone page for an urgent row (MYK9-2402); absent when the row is not urgent. */
  page?: OperatorAlertPage | null;
}

/** page_state, as page-operator writes it. */
export type OperatorPageState = 'pending' | 'paged' | 'no_device' | 'failed';

/** What the board says about an urgent alert's page. Counts come from page_detail. */
export interface OperatorAlertPage {
  state: OperatorPageState;
  attempts: number;
  pagedAt: string | null;
  /** When the reminder was claimed. Not proof it went out: see `reminder`. */
  remindedAt: string | null;
  /** The reminder's recorded result (page_detail.reminder), or null when none was recorded. */
  reminder: { at: string | null; accepted: number; attempts: number } | null;
  accepted: number;
  failed: number;
  devices: number;
}

/** Raw row shape as returned by PostgREST for `operator_alerts`. */
export interface OperatorAlertRow {
  id: string;
  created_at: string;
  source: string;
  severity: string;
  title: string;
  detail: unknown;
  dedupe_key: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  /** MYK9-2402 page columns. */
  urgent?: boolean | null;
  page_state?: string | null;
  page_attempts?: number | null;
  /** The database's count of reminder claims; the cap is enforced on this. */
  reminder_attempts?: number | null;
  paged_at?: string | null;
  reminded_at?: string | null;
  page_detail?: unknown;
}
