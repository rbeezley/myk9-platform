import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getOfficialPdfReportConfig } from '../officialPdfReports';
import { lacksSyncedEntries } from '../syncedEntriesGate';

const synced = vi.hoisted(() => vi.fn());
vi.mock('@/services/replication/entriesShowSyncState', () => ({ hasShowEntriesSynced: synced }));

const config = (reportId: string) => getOfficialPdfReportConfig(reportId, null)!;

describe('lacksSyncedEntries (MYK9-3683)', () => {
  beforeEach(() => {
    synced.mockReset();
    synced.mockResolvedValue(false);
  });

  it.each([
    'asca-scent-detection-trial-report',
    'asca-scent-detection-trial-roster',
    'asca-scent-detection-gross-receipts',
  ])('holds back %s until the show has synced', async reportId => {
    expect(await lacksSyncedEntries(config(reportId), 'show-1')).toBe(true);
    expect(synced).toHaveBeenCalledWith('show-1');

    synced.mockResolvedValue(true);
    expect(await lacksSyncedEntries(config(reportId), 'show-1')).toBe(false);
  });

  it('leaves other forms alone', async () => {
    expect(await lacksSyncedEntries(config('trial-secretary-report'), 'show-1')).toBe(false);
    expect(synced).not.toHaveBeenCalled();
  });
});
