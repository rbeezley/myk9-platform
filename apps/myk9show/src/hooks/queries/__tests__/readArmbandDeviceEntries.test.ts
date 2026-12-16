/** MYK9-3138: the device-copy rows have the shape the server read returns. */
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ synced: true }));

vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: async () => state.synced,
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: async () => ({
    data: [{ id: 't1', date: '2026-12-20', registry_id: null }],
    error: null,
  }),
}));
vi.mock('../useShowClassRows', () => ({
  readTrialClassRows: async () => [{ id: 'c1', trial_id: 't1' }],
}));
vi.mock('../readReportEntries', () => ({
  readReportEntries: async () => ({
    entries: [
      {
        id: 'e1',
        dog_id: 'd1',
        class_id: 'c1',
        armband: '101',
        is_day_of_show: true,
        entry_status: 'confirmed',
        check_in_status: 'no-status',
        handler: null,
        handler_identity: { name: 'Pat Owner', person: null, source: 'owner' },
        dog: { call_name: 'Rex', registrations: [{ organization: 'AKC', breed: 'Beagle' }] },
      },
    ],
    registrationsReadComplete: true,
    catalogProfilesReadComplete: true,
  }),
}));

import { readArmbandDeviceEntries } from '../readArmbandDeviceEntries';
import { mapEntryToArmbandLabelEntry } from '../useArmbandLabelData';

describe('readArmbandDeviceEntries', () => {
  it('returns rows the label mapping reads as a printable entry', async () => {
    state.synced = true;
    const rows = await readArmbandDeviceEntries('show-1');
    expect(mapEntryToArmbandLabelEntry(rows[0]!)).toMatchObject({
      id: 'e1',
      dogId: 'd1',
      classId: 'c1',
      trialId: 't1',
      calendarDay: '2026-12-20',
      armband: 101,
      callName: 'Rex',
      handler: 'Pat Owner',
      isDayOfShow: true,
    });
  });

  it('refuses a show this device never finished downloading', async () => {
    state.synced = false;
    await expect(readArmbandDeviceEntries('show-1')).rejects.toThrow(/no saved copy/);
  });
});
