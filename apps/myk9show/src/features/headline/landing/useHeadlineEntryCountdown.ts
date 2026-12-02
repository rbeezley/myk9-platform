import { useCountdown, type CountdownValue } from '@/features/heritage/hooks/useCountdown';
import type { HeritageLandingData } from '@/features/heritage/landing/types';

/** The countdown to the show's closing moment: its entry-window zone and closing clock time. */
export function useHeadlineEntryCountdown(
  data: Pick<HeritageLandingData, 'entryCloseDate' | 'timezone' | 'entryWindow'>
): CountdownValue {
  return useCountdown(
    data.entryCloseDate,
    data.entryWindow?.timeZone ?? data.timezone,
    data.entryWindow?.closeTime
  );
}
