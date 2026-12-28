import { describe, expect, it } from 'vitest';

import type { ReportProps } from '@/lib/reports/types';

import { getOfficialPdfReportConfig } from '../officialPdfReports';
import { lacksSyncedEntries } from '../syncedEntriesGate';

const config = (reportId: string) => getOfficialPdfReportConfig(reportId, null)!;
const props = (onlineRead: boolean) =>
  ({ entries: [{ id: 'e1' }, { id: 'e2', onlineRead }] }) as unknown as ReportProps;

describe('lacksSyncedEntries (MYK9-3683)', () => {
  it.each([
    'asca-scent-detection-trial-report',
    'asca-scent-detection-trial-roster',
    'asca-scent-detection-gross-receipts',
  ])('holds back %s when any row came from the online read', reportId => {
    expect(lacksSyncedEntries(config(reportId), props(true))).toBe(true);
    expect(lacksSyncedEntries(config(reportId), props(false))).toBe(false);
  });

  it('leaves other forms alone', () => {
    expect(lacksSyncedEntries(config('trial-secretary-report'), props(true))).toBe(false);
  });
});
