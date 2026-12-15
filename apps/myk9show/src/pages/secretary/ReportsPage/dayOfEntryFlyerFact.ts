import { formatPremiumEntryMoment } from '@/features/premium/premiumEntryWindow';
import { showEntryUrl } from '@/features/dayOfEntry/dayOfEntryRule';
import type { ReportProps } from '@/lib/reports/types';
import type { Show } from '@/types/show-types';
import type { DbTrial } from '@/types/database-mappings';

/**
 * MYK9-3065: what the Show Flyer needs to print the "enter today" QR code, or undefined when the
 * show does not take day-of entries. The close is read in the first trial's zone, the same zone
 * the server resolves the entry window in; no trial reads as the server's default.
 */
export function buildDayOfEntryFlyerFact(
  show: {
    id: Show['id'];
    acceptsDayOfEntries?: Show['acceptsDayOfEntries'];
    entryCloseDate?: Show['entryCloseDate'];
    entryCloseTime?: Show['entryCloseTime'];
  },
  trials: readonly Pick<DbTrial, 'date' | 'timezone'>[]
): ReportProps['dayOfEntry'] | undefined {
  if (!show.acceptsDayOfEntries) return undefined;
  const firstTrial = [...trials].sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    enterUrl: showEntryUrl(show.id),
    closes: formatPremiumEntryMoment(
      show.entryCloseDate ?? null,
      show.entryCloseTime ?? null,
      firstTrial?.timezone
    ),
  };
}
