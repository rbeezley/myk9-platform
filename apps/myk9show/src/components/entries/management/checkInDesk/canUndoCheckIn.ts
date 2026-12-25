import { deskStatusEditableFor } from './deskEditable';
import { mapEntryStatus } from '@/services/entryDisplay/entryStatusUiAdapter';
import { mapClassEntryStatus } from '@/utils/entryManagementUtils';
import type { StoredCheckInFacts } from '@/services/show-day/checkInStatus';

/**
 * Whether Undo may put this run back: it is still checked in, and the Check-in desk would still let
 * its status change. A score does not touch the check-in status, so a run scored since is kept.
 */
export function canUndoCheckIn(stored: StoredCheckInFacts | null): boolean {
  if (!stored || stored.checkInStatus !== 'checked-in') return false;
  return deskStatusEditableFor({
    entryStatus: mapEntryStatus(stored.entryStatus),
    classStatus: mapClassEntryStatus(stored.entryStatus),
    checkInStatus: stored.checkInStatus,
    isScored: stored.isScored,
  });
}
