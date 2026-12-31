import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { executeMutation } from './mutation-execute';
import type { Logger } from './dependencies';
import type { PendingMutation } from './types';

/**
 * MYK9-3858: every upload says how long the write waited in the queue, so the
 * database can tell a class that is starting now from one scored offline hours
 * ago. A real client over a stub fetch: the header is checked on the wire.
 */
const SAVED_AT = Date.UTC(2027, 2, 6, 15, 0, 0);
const logger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as unknown as Logger;

function mutation(overrides: Partial<PendingMutation>): PendingMutation {
  return {
    id: 'mutation-1',
    tableName: 'classes',
    operation: 'UPDATE',
    rowId: 'row-1',
    data: { status: 'in_progress' },
    timestamp: SAVED_AT,
    retries: 0,
    status: 'pending',
    ...overrides,
  };
}

async function sentHeader(pending: PendingMutation): Promise<string | null> {
  let header: string | null = null;
  const client = createClient('http://replication.test', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (_input, init) => {
        header = new Headers(init?.headers).get('x-myk9-queued-ms');
        const isRpc = pending.rpc !== undefined;
        return new Response(isRpc ? '2' : '[{"id":"row-1","version":2}]', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    },
  });
  await executeMutation(client, logger, pending);
  return header;
}

describe('queued write age header', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SAVED_AT + 2 * 60 * 60 * 1000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each<[string, Partial<PendingMutation>]>([
    ['a table update (secretary hand start)', {}],
    ['a table insert', { operation: 'INSERT' }],
    ['a table delete', { operation: 'DELETE' }],
    [
      'a ringside score RPC',
      { tableName: 'entries', rpc: { name: 'ringside_update_entry', fields: {} } },
    ],
    ['a ringside class RPC', { rpc: { name: 'ringside_update_class', fields: {} } }],
    ['an RPC insert', { operation: 'INSERT', rpc: { name: 'desk_add_entry', args: {} } }],
  ])('sends how long %s waited', async (_label, overrides) => {
    expect(await sentHeader(mutation(overrides))).toBe(String(2 * 60 * 60 * 1000));
  });

  it('sends zero rather than a negative age when the device clock moved back', async () => {
    expect(await sentHeader(mutation({ timestamp: SAVED_AT + 3 * 60 * 60 * 1000 }))).toBe('0');
  });
});
