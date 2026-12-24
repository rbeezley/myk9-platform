/** Everything a draw, or undoing one, changes: the draw's own reads and the places and offers it moves. */
import type { QueryClient } from '@tanstack/react-query';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { reconfirmShowPhase, showEntryMethodKey } from '@/features/registration/useShowEntryMethod';
import { drawPeriodEndedKey } from '@/features/registration/useDrawPeriodGate';
import { waitListSettingsKey } from './useWaitListSwitch';
import { drawStateKey, drawUndoKey } from './drawState';
import { drawEntriesKey } from './drawEntries';

export function invalidateAfterDraw(queryClient: QueryClient, showId: string): void {
  void reconfirmShowPhase(showId);
  void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
  void queryClient.invalidateQueries({ queryKey: drawEntriesKey(showId) });
  void queryClient.invalidateQueries({ queryKey: drawUndoKey(showId) });
  // Removed, not marked stale: a second draw leaves different dogs unplaced.
  queryClient.removeQueries({ queryKey: ['entry-draw-unplaced', showId] });
  void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
  // Registration on this device must not keep offering the draw or the pending notice.
  void queryClient.invalidateQueries({ queryKey: showEntryMethodKey(showId) });
  void queryClient.invalidateQueries({ queryKey: drawPeriodEndedKey(showId) });
  // The draw moved places: class availability must not show the old ones (Codex r11).
  void queryClient.invalidateQueries({ queryKey: classAvailabilityQueryKey(showId) });
  void queryClient.invalidateQueries({ queryKey: ['waitlist', showId] });
  void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
  // The waitlist and entries live in the local replica: ask for a pass so they catch up now.
  window.dispatchEvent(new Event('replication:sync-requested'));
}
