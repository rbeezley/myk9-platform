import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportDbEntry } from '@/lib/reports/types';
import { resolveReportPayer } from '@/pages/secretary/ReportsPage/reportPayer';
import { ID_CHUNK_SIZE } from '@/utils/chunkIds';
import { getEntriesByShowFromReplication } from './reads';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  entries: [] as Array<Record<string, unknown>>,
}));

vi.mock('../supabaseClient', () => ({
  supabase: { from: mocks.from },
  createDatabaseError: vi.fn(),
  logQuery: vi.fn(),
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  assertShowEntriesNotForeign: vi.fn(async () => undefined),
  hasShowEntriesSynced: vi.fn(async () => true),
  hasUnsavedWritesAmong: vi.fn(async () => false),
  areEntryRowsFromSyncedShows: vi.fn(async () => true),
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { getEntriesByShow: vi.fn(async () => mocks.entries) },
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { getAllDogs: vi.fn(async () => []) },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { getAllOrThrow: vi.fn(async () => []) },
}));
vi.mock('./armbandBackfill', () => ({
  backfillMissingArmbands: vi.fn(async (rows: unknown[]) => rows),
}));
vi.mock('./secretaryLocalPlacements', () => ({
  withLocalPlacementRows: vi.fn(async (_raw: unknown, rows: unknown[]) => rows),
}));
vi.mock('../_shared/read-shape', async importOriginal => ({
  ...(await importOriginal<typeof import('../_shared/read-shape')>()),
  readWithReplicationFallback: vi.fn(async ({ replication }) => replication()),
}));

const COUNT = 250;

/** An `enrollments` builder; `fail` decides which `.in()` batches error. */
function fakeEnrollments(fail: (ids: string[]) => boolean = () => false) {
  const batches: string[][] = [];
  mocks.from.mockImplementation(() => {
    let ids: string[] = [];
    const query = {
      select: () => query,
      in: (_column: string, batch: string[]) => {
        ids = batch;
        return query;
      },
      abortSignal: async () => {
        batches.push(ids);
        if (fail(ids)) return { data: null, error: { message: 'URI too long' } };
        return {
          data: ids.map(id => ({
            id,
            payment_status: 'paid',
            handler_id: `payer-${id}`,
            payer: { first_name: 'Pat', last_name: id },
          })),
          error: null,
        };
      },
    };
    return query;
  });
  return batches;
}

async function readRows(): Promise<ReportDbEntry[]> {
  const result = await getEntriesByShowFromReplication('show-1');
  return result.data as unknown as ReportDbEntry[];
}

describe('report entry reads: entry form financials (MYK9-3472)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.entries = Array.from({ length: COUNT }, (_, index) => ({
      id: `entry-${index}`,
      showId: 'show-1',
      entryStatus: 'confirmed',
      registrationId: `reg-${index}`,
    }));
  });

  it('names every payer on a large show, in bounded batches', async () => {
    const batches = fakeEnrollments();

    const rows = await readRows();

    expect(batches.map(batch => batch.length)).toEqual([ID_CHUNK_SIZE, ID_CHUNK_SIZE, 50]);
    expect(rows).toHaveLength(COUNT);
    for (const row of rows) {
      expect(resolveReportPayer(row).payerName).toBe(`Pat ${row.registration_id}`);
      expect(row.registration_read_failed).toBeUndefined();
    }
  });

  it('flags only the rows whose batch failed', async () => {
    fakeEnrollments(ids => ids.includes('reg-0'));

    const rows = await readRows();

    expect(rows.filter(row => row.registration_read_failed)).toHaveLength(ID_CHUNK_SIZE);
    expect(rows.filter(row => row.registration?.payment_status === 'paid')).toHaveLength(
      COUNT - ID_CHUNK_SIZE
    );
  });

  // The build targets Safari 14.1, which has no `AbortSignal.timeout`.
  it('reads the forms where AbortSignal.timeout does not exist', async () => {
    fakeEnrollments();
    const original = AbortSignal.timeout;
    Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
    try {
      const rows = await readRows();

      expect(rows.filter(row => row.registration_read_failed)).toHaveLength(0);
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: original });
    }
  });
});
