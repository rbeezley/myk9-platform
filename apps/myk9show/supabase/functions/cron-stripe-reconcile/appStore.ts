// The app side of the nightly Stripe reconciliation (MYK9-1957): service-role reads of the
// money tables, and the job's two writes through RPCs (its result) and alertAdmin (its
// alerts, outside this file). Every table call here is a select; appStore.test.ts runs the
// whole store against a recording client and fails on any insert, update, upsert or delete.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import type {
  OrderRefundRow,
  OrderRow,
  PayoutRow,
  RefundAttemptRow,
  RefundRequestRow,
} from './reconcileTypes.ts';

const PAGE = 1000;
const ID_CHUNK = 100;

type Rows = { data: unknown[] | null; error: { message: string } | null };

export interface StoredStatus {
  scheduledAt: string | null;
  finishedAt: string | null;
  result: Record<string, unknown> | null;
}

/** Every page of one select; PostgREST caps a response at 1000 rows. */
async function readAll(page: (from: number, to: number) => PromiseLike<Rows>): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return all;
  }
}

async function byIds(
  ids: Iterable<string>,
  read: (chunk: string[]) => Promise<unknown[]>
): Promise<unknown[]> {
  const unique = [...new Set(ids)].filter(Boolean).sort();
  const all: unknown[] = [];
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    all.push(...(await read(unique.slice(i, i + ID_CHUNK))));
  }
  return all;
}

/** created or updated at or after `sinceIso`. */
function touchedSince(sinceIso: string): string {
  return `created_at.gte."${sinceIso}",updated_at.gte."${sinceIso}"`;
}

const ORDER_COLUMNS = 'id, stripe_payment_intent_id, amount_cents, status, created_at';
const REQUEST_COLUMNS = 'id, kind, reason, stripe_payment_intent_id, amount_cents';
const LEDGER_COLUMNS =
  'stripe_refund_id, stripe_payment_intent_id, amount_cents, state, created_at';
const ATTEMPT_COLUMNS = `id, stripe_refund_id, status, created_at, request:refund_requests(${REQUEST_COLUMNS})`;
const PAYOUT_COLUMNS =
  'id, show_id, status, amount_cents, stripe_transfer_id, paid_stripe_account_id, created_at';

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));

function toOrder(r: Raw): OrderRow {
  return {
    id: String(r.id),
    paymentIntentId: str(r.stripe_payment_intent_id),
    amountCents: num(r.amount_cents),
    status: str(r.status),
    createdAt: str(r.created_at),
  };
}

function toRequest(r: Raw): RefundRequestRow {
  return {
    id: String(r.id),
    kind: String(r.kind),
    reason: String(r.reason),
    paymentIntentId: String(r.stripe_payment_intent_id),
    amountCents: num(r.amount_cents),
  };
}

function toLedger(r: Raw): OrderRefundRow {
  return {
    stripeRefundId: String(r.stripe_refund_id),
    paymentIntentId: String(r.stripe_payment_intent_id),
    amountCents: num(r.amount_cents),
    state: String(r.state),
    createdAt: String(r.created_at),
  };
}

function toAttempt(r: Raw): RefundAttemptRow | null {
  const request = Array.isArray(r.request) ? r.request[0] : r.request;
  if (!request || typeof request !== 'object') return null;
  return {
    id: String(r.id),
    stripeRefundId: str(r.stripe_refund_id),
    status: String(r.status),
    createdAt: String(r.created_at),
    request: toRequest(request as Raw),
  };
}

function toPayout(r: Raw): PayoutRow {
  return {
    id: String(r.id),
    showId: String(r.show_id),
    status: String(r.status),
    amountCents: num(r.amount_cents),
    stripeTransferId: str(r.stripe_transfer_id),
    paidStripeAccountId: str(r.paid_stripe_account_id),
    createdAt: String(r.created_at),
  };
}

const rows = <T>(list: unknown[], map: (r: Raw) => T | null): T[] =>
  list.map(r => map(r as Raw)).filter((r): r is T => r !== null);

export function createAppStore(supabase: SupabaseClient) {
  const from = (table: string) => supabase.from(table);
  return {
    async readSettings(): Promise<{ livemode: boolean; livemodeSince: string | null }> {
      const { data, error } = await from('platform_settings')
        .select('stripe_livemode, stripe_livemode_since')
        .limit(1)
        .maybeSingle();
      if (error || !data) throw new Error(`platform_settings: ${error?.message ?? 'no row'}`);
      const row = data as Raw;
      return {
        livemode: row.stripe_livemode === true,
        livemodeSince: str(row.stripe_livemode_since),
      };
    },
    async readStatus(): Promise<StoredStatus | null> {
      const { data, error } = await supabase.rpc('stripe_reconciliation_last_result');
      if (error) throw new Error(`stripe_reconciliation_last_result: ${error.message}`);
      if (!data || typeof data !== 'object') return null;
      const row = data as Raw;
      const result = row.result && typeof row.result === 'object' ? (row.result as Raw) : null;
      return { scheduledAt: str(row.scheduled_at), finishedAt: str(row.finished_at), result };
    },
    async saveResult(result: Record<string, unknown>): Promise<void> {
      const { error } = await supabase.rpc('record_stripe_reconciliation_result', {
        p_result: result,
      });
      if (error) throw new Error(`record_stripe_reconciliation_result: ${error.message}`);
    },
    async ordersTouchedSince(sinceIso: string): Promise<OrderRow[]> {
      const list = await readAll((a, b) =>
        from('stripe_orders')
          .select(ORDER_COLUMNS)
          .eq('order_type', 'entry')
          .or(touchedSince(sinceIso))
          .order('id')
          .range(a, b)
      );
      return rows(list, toOrder);
    },
    async ordersByIntent(ids: Iterable<string>): Promise<OrderRow[]> {
      const list = await byIds(ids, chunk =>
        readAll((a, b) =>
          from('stripe_orders')
            .select(ORDER_COLUMNS)
            .eq('order_type', 'entry')
            .in('stripe_payment_intent_id', chunk)
            .order('id')
            .range(a, b)
        )
      );
      return rows(list, toOrder);
    },
    async refundRequestsByIntent(ids: Iterable<string>): Promise<RefundRequestRow[]> {
      const list = await byIds(ids, chunk =>
        readAll((a, b) =>
          from('refund_requests')
            .select(REQUEST_COLUMNS)
            .in('stripe_payment_intent_id', chunk)
            .order('id')
            .range(a, b)
        )
      );
      return rows(list, toRequest);
    },
    async ledgerTouchedSince(sinceIso: string): Promise<OrderRefundRow[]> {
      const list = await readAll((a, b) =>
        from('stripe_order_refunds')
          .select(LEDGER_COLUMNS)
          .or(touchedSince(sinceIso))
          .order('stripe_refund_id')
          .range(a, b)
      );
      return rows(list, toLedger);
    },
    async ledgerByRefund(ids: Iterable<string>): Promise<OrderRefundRow[]> {
      const list = await byIds(ids, chunk =>
        readAll((a, b) =>
          from('stripe_order_refunds')
            .select(LEDGER_COLUMNS)
            .in('stripe_refund_id', chunk)
            .order('stripe_refund_id')
            .range(a, b)
        )
      );
      return rows(list, toLedger);
    },
    /** Touched since, or still in flight whatever its age. */
    async attemptsTouchedOrPending(sinceIso: string): Promise<RefundAttemptRow[]> {
      const list = await readAll((a, b) =>
        from('refund_request_attempts')
          .select(ATTEMPT_COLUMNS)
          .not('stripe_refund_id', 'is', null)
          .or(`${touchedSince(sinceIso)},status.eq.pending`)
          .order('id')
          .range(a, b)
      );
      return rows(list, toAttempt);
    },
    async attemptsByRefund(ids: Iterable<string>): Promise<RefundAttemptRow[]> {
      const list = await byIds(ids, chunk =>
        readAll((a, b) =>
          from('refund_request_attempts')
            .select(ATTEMPT_COLUMNS)
            .in('stripe_refund_id', chunk)
            .order('id')
            .range(a, b)
        )
      );
      return rows(list, toAttempt);
    },
    async payoutsTouchedSince(sinceIso: string): Promise<PayoutRow[]> {
      const list = await readAll((a, b) =>
        from('show_payouts')
          .select(PAYOUT_COLUMNS)
          .or(touchedSince(sinceIso))
          .order('id')
          .range(a, b)
      );
      return rows(list, toPayout);
    },
    /** For the 90-day reversal re-read. */
    async payoutsCompletedSince(sinceIso: string): Promise<PayoutRow[]> {
      const list = await readAll((a, b) =>
        from('show_payouts')
          .select(PAYOUT_COLUMNS)
          .eq('status', 'completed')
          .gte('completed_at', sinceIso)
          .order('id')
          .range(a, b)
      );
      return rows(list, toPayout);
    },
    async payoutsByTransfer(ids: Iterable<string>): Promise<PayoutRow[]> {
      const list = await byIds(ids, chunk =>
        readAll((a, b) =>
          from('show_payouts')
            .select(PAYOUT_COLUMNS)
            .in('stripe_transfer_id', chunk)
            .order('id')
            .range(a, b)
        )
      );
      return rows(list, toPayout);
    },
    /** Dispute ids the webhook alerted on (open or resolved). */
    async alertedDisputeIds(ids: Iterable<string>): Promise<string[]> {
      const keys = [...new Set(ids)].map(id => `dispute-created-${id}`);
      const list = await byIds(keys, chunk =>
        readAll((a, b) =>
          from('operator_alerts')
            .select('dedupe_key')
            .eq('source', 'stripe-webhook')
            .in('dedupe_key', chunk)
            .order('id')
            .range(a, b)
        )
      );
      return list
        .map(r => str((r as Raw).dedupe_key))
        .filter((k): k is string => k !== null)
        .map(k => k.slice('dispute-created-'.length));
    },
  };
}

export type AppStore = ReturnType<typeof createAppStore>;
