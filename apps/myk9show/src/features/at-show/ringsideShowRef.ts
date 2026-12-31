import type { StoreShow as Show } from '@/types/show-types';
import type { RingsideShowRef } from './ringsideEntryResolver';

/** Fill a ref's name and where/when from the show store; an unknown show keeps only its name. */
export function ringsideShowRef(ref: RingsideShowRef, known: Show | undefined): RingsideShowRef {
  return {
    ...ref,
    showName: ref.showName ?? known?.name ?? null,
    venueName: known?.venueName ?? null,
    city: known?.city ?? null,
    state: known?.state ?? null,
    startDate: known?.startDate ?? null,
    endDate: known?.endDate ?? null,
  };
}
