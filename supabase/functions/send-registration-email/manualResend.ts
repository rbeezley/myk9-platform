// Manual resends of a registration's email (MYK9-3458). Deno-free so vitest can import it.

/** A manual resend is accepted once in this long: the client cooldown can be bypassed. */
export const RESEND_WINDOW_MS = 60_000;
/** More rows than one window can hold, so no sent email hides behind failed attempts. */
const HISTORY_ROWS = 20;

export interface SendHistoryRow {
  id: string;
  status: string;
  created_at: string;
}

/** The slice of the Supabase client the plan needs; a fake satisfies it in tests. */
export interface SendHistoryClient {
  from(table: 'email_log'): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): {
        eq(
          column: string,
          value: string
        ): {
          order(
            column: 'created_at',
            options: { ascending: boolean }
          ): {
            limit(count: number): PromiseLike<{
              data: SendHistoryRow[] | null;
              error: { message: string } | null;
            }>;
          };
        };
      };
    };
  };
}

export type ManualResendPlan =
  { recentlySent: true } | { recentlySent: false; idempotencyKey: string };

/**
 * Whether to send, and under which Resend key. Resend answers a key it has seen in the last 24
 * hours without sending, so the key names the send that came before this one: a resend after any
 * logged attempt (sent, bounced or failed) sends again, while requests racing each other see the
 * same history and send one email. The retries inside sendResendEmailWithRetry reuse the key.
 * A failed or bounced email does not count against the window. Throws when the log cannot be read.
 */
export async function planManualResend(
  client: SendHistoryClient,
  registrationId: string,
  nowMs: number
): Promise<ManualResendPlan> {
  const { data, error } = await client
    .from('email_log')
    .select('id, status, created_at')
    .eq('related_id', registrationId)
    .eq('email_type', 'registration_confirmation')
    .order('created_at', { ascending: false })
    .limit(HISTORY_ROWS);
  if (error) throw new Error(`Could not read the email history: ${error.message}`);
  const rows = data ?? [];
  const recentlySent = rows.some(
    row =>
      (row.status === 'sent' || row.status === 'delivered') &&
      nowMs - Date.parse(row.created_at) < RESEND_WINDOW_MS
  );
  if (recentlySent) return { recentlySent: true };
  return {
    recentlySent: false,
    idempotencyKey: `registration-resend:${registrationId}:${rows[0]?.id ?? 'first'}`,
  };
}
