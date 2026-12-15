import { formatPremiumEntryMoment } from '@/features/premium/premiumEntryWindow';
import { getEntryWindowTimezone, type EntryWindowTrial } from '@/utils/entryWindowDate';
import { showEntryUrl } from '@/features/dayOfEntry/dayOfEntryRule';
import type { ReportProps } from '@/lib/reports/types';
import type { Show } from '@/types/show-types';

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
  trials: readonly EntryWindowTrial[]
): ReportProps['dayOfEntry'] | undefined {
  if (!show.acceptsDayOfEntries) return undefined;
  return {
    enterUrl: showEntryUrl(show.id),
    closes: formatPremiumEntryMoment(
      show.entryCloseDate ?? null,
      show.entryCloseTime ?? null,
      getEntryWindowTimezone(trials)
    ),
  };
}
