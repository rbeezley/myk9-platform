// @vitest-environment node
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { describe, expect, it, vi } from 'vitest';
import { createAppStore } from './appStore';
import { runReconcile, type ReconcileAlert } from './reconcileRun';
import { createStripeReader, type ReconcileStripeClient } from './stripeReader';

const MONEY_TABLES = [
  'stripe_orders',
  'stripe_order_refunds',
  'refund_request_attempts',
  'refund_requests',
  'show_payouts',
  'entries',
];

interface Call {
  table: string;
  method: string;
  args: unknown[];
}

/**
 * A Supabase client that records every builder method called on every table and answers
 * each select with that table's rows. Filters are recorded, not applied.
 */
function recordingClient(rowsByTable: Record<string, unknown[]>) {
  const calls: Call[] = [];
  const rpcs: Array<{ name: string; args: unknown }> = [];
  const builder = (table: string): unknown => {
    const result = { data: rowsByTable[table] ?? [], error: null };
    const proxy: unknown = new Proxy(
      {},
      {
        get(_target, method: string) {
          if (method === 'then') {
            return (resolve: (v: unknown) => unknown) => resolve(result);
          }
          return (...args: unknown[]) => {
            calls.push({ table, method, args });
            if (method === 'maybeSingle') {
              return Promise.resolve({ data: result.data[0] ?? null, error: null });
            }
            return proxy;
          };
        },
      }
    );
    return proxy;
  };
  const client = {
    from: (table: string) => builder(table),
    rpc: async (name: string, args?: unknown) => {
      rpcs.push({ name, args });
      return { data: null, error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, calls, rpcs };
}

const created = Math.floor(Date.parse('2026-11-27T12:00:00Z') / 1000);

function stripe(): ReconcileStripeClient {
  const none = async () => ({ data: [], has_more: false });
  return {
    paymentIntents: {
      list: async () => ({
        data: [
          {
            id: 'pi_1',
            created,
            livemode: false,
            status: 'succeeded',
            amount_received: 5000,
            metadata: { type: 'entry' },
          },
        ],
        has_more: false,
      }),
      retrieve: vi.fn(),
    },
    refunds: { list: none, retrieve: vi.fn() },
    transfers: { list: none, retrieve: vi.fn() },
    disputes: { list: none },
  };
}

describe('createAppStore inside a whole run', () => {
  it('writes no money table: every table call is a read, and the only RPC write is the result', async () => {
    const { client, calls, rpcs } = recordingClient({
      platform_settings: [{ stripe_livemode: false, stripe_livemode_since: null }],
      stripe_orders: [
        {
          id: 'order-1',
          stripe_payment_intent_id: 'pi_1',
          amount_cents: 4000,
          status: 'succeeded',
          created_at: '2026-11-27T12:00:00Z',
        },
      ],
    });
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const result = await runReconcile({
      stripe: createStripeReader(stripe(), false),
      mode: 'test',
      store: createAppStore(client),
      alert,
      email: vi.fn(async () => ({ sent: true })),
      markEmailed: vi.fn(async () => {}),
      now: new Date('2026-11-29T03:30:00Z'),
      logger: { log: vi.fn(), error: vi.fn() },
    });

    expect(result).toMatchObject({ status: 'warn', differences: 1 });
    expect(alert).toHaveBeenCalledTimes(1);

    const writes = calls.filter(c => ['insert', 'update', 'upsert', 'delete'].includes(c.method));
    expect(writes).toEqual([]);
    const tables = [...new Set(calls.map(c => c.table))];
    expect(
      tables.every(t => [...MONEY_TABLES, 'platform_settings', 'operator_alerts'].includes(t))
    ).toBe(true);
    expect(calls.filter(c => c.method === 'select').length).toBeGreaterThan(0);

    expect(rpcs.map(r => r.name)).toEqual([
      'stripe_reconciliation_last_result',
      'record_stripe_reconciliation_result',
    ]);
    expect(rpcs[1]?.args).toEqual({ p_result: result });
  });

  it('reads entry orders only, and attempts that carry a refund id', async () => {
    const { client, calls } = recordingClient({});
    const store = createAppStore(client);
    await store.ordersTouchedSince('2026-11-22T03:30:00.000Z');
    await store.attemptsTouchedOrPending('2026-11-22T03:30:00.000Z');
    expect(calls).toContainEqual({
      table: 'stripe_orders',
      method: 'eq',
      args: ['order_type', 'entry'],
    });
    expect(calls).toContainEqual({
      table: 'refund_request_attempts',
      method: 'not',
      args: ['stripe_refund_id', 'is', null],
    });
    expect(calls).toContainEqual({
      table: 'refund_request_attempts',
      method: 'or',
      args: [
        'created_at.gte."2026-11-22T03:30:00.000Z",updated_at.gte."2026-11-22T03:30:00.000Z",status.eq.pending',
      ],
    });
  });

  it('matches a dispute to the webhook alert key dispute-created-<id>', async () => {
    const { client, calls } = recordingClient({
      operator_alerts: [{ dedupe_key: 'dispute-created-dp_1' }],
    });
    await expect(createAppStore(client).alertedDisputeIds(['dp_1', 'dp_2'])).resolves.toEqual([
      'dp_1',
    ]);
    expect(calls).toContainEqual({
      table: 'operator_alerts',
      method: 'eq',
      args: ['source', 'stripe-webhook'],
    });
    expect(calls).toContainEqual({
      table: 'operator_alerts',
      method: 'in',
      args: ['dedupe_key', ['dispute-created-dp_1', 'dispute-created-dp_2']],
    });
  });
});
