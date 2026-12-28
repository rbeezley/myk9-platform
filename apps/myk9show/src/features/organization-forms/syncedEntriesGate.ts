import type { ReportProps } from '@/lib/reports/types';

import type { OfficialPdfReportConfig } from './officialPdfReports';

export const ENTRIES_NOT_SYNCED_MESSAGE =
  "This show's entries have not finished downloading to this device. Stay online, wait a moment, reload the page and try again.";

/** True when the form must not be built: some of its rows came from the online fallback read. */
export function lacksSyncedEntries(config: OfficialPdfReportConfig, props: ReportProps): boolean {
  return config.needsSyncedEntries === true && props.entries.some(entry => entry.onlineRead);
}
