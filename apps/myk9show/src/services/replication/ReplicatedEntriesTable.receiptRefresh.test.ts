/**
 * MYK9-3607: the one-time full entry download that fills in order references is owed once per
 * show and signed-in account. The first download marked it under a placeholder while the next
 * start looked it up under the person, so every device downloaded every entry a second time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable } from './ReplicatedEntriesTable';
import { hasReceiptReferenceRefresh } from './ReplicatedEntriesTable.support';
import { supabase } from '@/services/database/supabaseClient';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn() },
}));

const SHOW = 'show-1';
const EPOCH = new Date(0).toISOString();

const row = {
  id: 'entry-1',
  show_id: SHOW,
  class_id: 'class-1',
  dog_id: 'dog-1',
  entry_status: 'confirmed',
  registration_confirmation_number: null,
  version: 1,
  updated_at: '2026-10-08T01:54:59.000000+00:00',
};

/** Every `updated_at` floor a row read asked for; the epoch means "every entry again". */
let floors: string[] = [];
let duringRead: (() => void) | undefined;

function mockServer() {
  const chain: Record<string, unknown> = {};
  let headOnly = false;
  let after: boolean | undefined;
  for (const step of ['order', 'eq', 'range', 'in', 'abortSignal']) {
    chain[step] = vi.fn(() => chain);
  }
  chain.select = vi.fn((_columns: string, options?: { head?: boolean }) => {
    headOnly = options?.head === true;
    after = false;
    return chain;
  });
  chain.gt = vi.fn((_column: string, value: string) => {
    floors.push(value);
    return chain;
  });
  // The keyset page after the first: nothing left.
  chain.or = vi.fn(() => {
    after = true;
    return chain;
  });
  chain.then = (resolve: (value: unknown) => unknown) => {
    if (!headOnly) {
      duringRead?.();
      duringRead = undefined;
    }
    return resolve({ data: after ? [] : [row], error: null, count: 1 });
  };
  vi.mocked(supabase.from).mockReturnValue(chain as never);
}

let account: string | null = null;

function signIn(userId: string | null) {
  account = userId;
}

/** An app start: a new table over the same device storage. */
async function start(): Promise<string[]> {
  floors = [];
  const table = new ReplicatedEntriesTable();
  vi.spyOn(table, 'getCurrentAuthUserId').mockImplementation(async () => account);
  await table.refreshReceiptReferencesForUser();
  await table.sync(SHOW);
  return floors;
}

/** Which accounts the refresh is recorded for. The engine's own full downloads cannot show it. */
const recordedFor = () =>
  ['account-a', 'account-b', 'anonymous'].filter(id => hasReceiptReferenceRefresh(SHOW, id));

const fullReads = (read: string[]) => read.filter(floor => floor === EPOCH).length;

describe('entries receipt-reference refresh across app starts (MYK9-3607)', () => {
  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    localStorage.clear();
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { message: 'none' } } as never);
    mockServer();
    signIn('account-a');
    duringRead = undefined;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    localStorage.clear();
  });

  it('downloads everything on the first start only', async () => {
    expect(fullReads(await start())).toBe(1);
    expect(recordedFor()).toEqual(['account-a']);
    expect(fullReads(await start())).toBe(0);
    expect(fullReads(await start())).toBe(0);
  });

  it('still refreshes once a device whose saved entries predate the refresh', async () => {
    await start();
    localStorage.clear();

    expect(fullReads(await start())).toBe(1);
    expect(fullReads(await start())).toBe(0);
  });

  it('gives a second account on a shared device its own refresh', async () => {
    await start();
    signIn('account-b');

    expect(fullReads(await start())).toBe(1);
    expect(recordedFor()).toEqual(['account-a', 'account-b']);
    expect(fullReads(await start())).toBe(0);
  });

  it('records nothing when the account changes during the download', async () => {
    duringRead = () => signIn('account-b');
    await start();

    expect(recordedFor()).toEqual([]);
    expect(fullReads(await start())).toBe(1);
    expect(recordedFor()).toEqual(['account-b']);
  });
});
