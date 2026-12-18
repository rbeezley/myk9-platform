import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { clearLoadTrialPacketSnapshots } from './loadPacketCleanup';
import type { ApiResult, RetryPolicy } from './loadPacketCleanupRetry';

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const SNAPSHOTS = [
  { id: 'snapshot-a1', show_id: SHOW_ID, storage_path: `${SHOW_ID}/packet-a.pdf` },
  { id: 'snapshot-a2', show_id: SHOW_ID, storage_path: `${SHOW_ID}/packet-a.pdf` },
  { id: 'snapshot-b1', show_id: SHOW_ID, storage_path: `${SHOW_ID}/packet-b.pdf` },
];
const OK = { data: SNAPSHOTS, error: null, status: 200 };
const VERIFIED = { data: [], error: null, status: 200 };
// The run 39390552156 response: a gateway timeout whose body is plain text.
const GATEWAY_TIMEOUT = {
  data: null,
  error: { message: 'upstream request timeout', code: '', details: '', hint: '' },
  status: 504,
};

function createClient(options?: {
  reads?: ApiResult<unknown>[];
  removes?: ApiResult<unknown>[];
  concurrentSnapshot?: boolean;
}) {
  const reads = options?.reads ?? [
    OK,
    options?.concurrentSnapshot ? { data: [{ id: 'snapshot-c1' }], error: null } : VERIFIED,
  ];
  const selectEq = vi.fn();
  const ltFilter = vi.fn();
  const gteFilter = vi.fn().mockReturnValue({ lt: ltFilter });
  for (const read of reads) {
    selectEq.mockResolvedValueOnce(read);
    ltFilter.mockResolvedValueOnce(read);
  }
  const deleteIn = vi.fn().mockResolvedValue({ data: null, error: null, status: 204 });
  const remove = vi.fn();
  for (const result of options?.removes ?? [{ data: [], error: null }]) {
    remove.mockResolvedValueOnce(result);
  }
  const from = vi.fn().mockReturnValue({
    select: vi.fn().mockReturnValue({ eq: selectEq, gte: gteFilter }),
    delete: vi.fn().mockReturnValue({ in: deleteIn }),
  });
  const storageFrom = vi.fn().mockReturnValue({ remove });
  const client = { from, storage: { from: storageFrom } } as unknown as SupabaseClient;

  return { client, deleteIn, gteFilter, ltFilter, remove, selectEq, storageFrom };
}

function retryPolicy(): RetryPolicy & { sleeps: number[]; logs: string[] } {
  const sleeps: number[] = [];
  const logs: string[] = [];
  return {
    attempts: 4,
    baseDelayMs: 2_000,
    sleep: async ms => {
      sleeps.push(ms);
    },
    log: message => logs.push(message),
    sleeps,
    logs,
  };
}

describe('load trial packet cleanup', () => {
  it('removes each immutable object before deleting its audit rows', async () => {
    const { client, deleteIn, remove, storageFrom } = createClient();

    await expect(clearLoadTrialPacketSnapshots(client, SHOW_ID, retryPolicy())).resolves.toEqual({
      objectsRemoved: 2,
      rowsRemoved: 3,
    });
    expect(storageFrom).toHaveBeenCalledWith('trial-packets');
    expect(remove).toHaveBeenCalledWith([`${SHOW_ID}/packet-a.pdf`, `${SHOW_ID}/packet-b.pdf`]);
    expect(deleteIn).toHaveBeenCalledWith('id', ['snapshot-a1', 'snapshot-a2', 'snapshot-b1']);
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(deleteIn.mock.invocationCallOrder[0]!);
  });

  it('clears every show in a uuid range and refuses a path under another show', async () => {
    const range = {
      from: 'a1090000-0000-0000-0010-000000000000',
      to: 'a1090000-0000-0000-0011-000000000000',
    };
    const loadRows = [
      {
        id: 'l1',
        show_id: 'a1090000-0000-0000-0010-100000000001',
        storage_path: 'a1090000-0000-0000-0010-100000000001/p.pdf',
      },
      {
        id: 'l2',
        show_id: 'a1090000-0000-0000-0010-200000000001',
        storage_path: 'a1090000-0000-0000-0010-200000000001/p.pdf',
      },
    ];
    const ok = createClient({ reads: [{ data: loadRows, error: null, status: 200 }, VERIFIED] });
    await expect(clearLoadTrialPacketSnapshots(ok.client, range, retryPolicy())).resolves.toEqual({
      objectsRemoved: 2,
      rowsRemoved: 2,
    });
    expect(ok.gteFilter).toHaveBeenCalledWith('show_id', range.from);
    expect(ok.ltFilter).toHaveBeenCalledWith('show_id', range.to);
    expect(ok.deleteIn).toHaveBeenCalledWith('id', ['l1', 'l2']);

    const bad = createClient({
      reads: [
        {
          data: [{ id: 'x', show_id: loadRows[0]!.show_id, storage_path: 'elsewhere/p.pdf' }],
          error: null,
          status: 200,
        },
      ],
    });
    await expect(clearLoadTrialPacketSnapshots(bad.client, range, retryPolicy())).rejects.toThrow(
      'outside its own show prefix'
    );
    expect(bad.remove).not.toHaveBeenCalled();
  });

  it('preserves audit rows when storage refuses the deletion, without retrying a 4xx', async () => {
    const { client, deleteIn, remove } = createClient({
      removes: [
        {
          data: null,
          error: { message: 'Bucket not found', status: 404, statusCode: '404' },
        },
      ],
    });
    const retry = retryPolicy();

    await expect(clearLoadTrialPacketSnapshots(client, SHOW_ID, retry)).rejects.toThrow(
      'Could not remove trial packet objects: Bucket not found (HTTP 404) after 1 attempt (not retried: not a transient failure)'
    );
    expect(remove).toHaveBeenCalledTimes(1);
    expect(retry.sleeps).toEqual([]);
    expect(deleteIn).not.toHaveBeenCalled();
  });

  it('retries the gateway timeout that failed run 39390552156 and then completes', async () => {
    const { client, deleteIn, selectEq } = createClient({
      reads: [GATEWAY_TIMEOUT, GATEWAY_TIMEOUT, OK, VERIFIED],
    });
    const retry = retryPolicy();

    await expect(clearLoadTrialPacketSnapshots(client, SHOW_ID, retry)).resolves.toEqual({
      objectsRemoved: 2,
      rowsRemoved: 3,
    });
    expect(selectEq).toHaveBeenCalledTimes(4);
    expect(retry.sleeps).toEqual([2_000, 4_000]);
    expect(retry.logs[0]).toBe(
      'Could not read trial packet snapshots: attempt 1/4 failed, upstream request timeout (HTTP 504); retrying in 2000 ms.'
    );
    expect(deleteIn).toHaveBeenCalledTimes(1);
  });

  it('names the status and attempt count once a Cloudflare 52x outlasts the retries', async () => {
    const originError = { data: null, error: { message: '' }, status: 522 };
    const { client, remove } = createClient({ reads: Array(4).fill(originError) });
    const retry = retryPolicy();

    await expect(clearLoadTrialPacketSnapshots(client, SHOW_ID, retry)).rejects.toThrow(
      'Could not read trial packet snapshots: no error message (HTTP 522) after 4 attempts'
    );
    expect(retry.sleeps).toEqual([2_000, 4_000, 8_000]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('retries a storage call that got no HTTP response at all', async () => {
    const { client, remove } = createClient({
      removes: [
        { data: null, error: { message: 'fetch failed', status: undefined } },
        { data: [], error: null },
      ],
    });
    const retry = retryPolicy();

    await clearLoadTrialPacketSnapshots(client, SHOW_ID, retry);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(retry.logs[0]).toContain('fetch failed (no HTTP response)');
  });

  it('fails closed when a snapshot appears during cleanup', async () => {
    const { client, deleteIn } = createClient({ concurrentSnapshot: true });

    await expect(clearLoadTrialPacketSnapshots(client, SHOW_ID, retryPolicy())).rejects.toThrow(
      'appeared during cleanup'
    );
    expect(deleteIn).toHaveBeenCalledWith('id', ['snapshot-a1', 'snapshot-a2', 'snapshot-b1']);
  });
});
