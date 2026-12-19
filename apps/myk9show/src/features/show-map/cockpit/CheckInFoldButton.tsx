import { Button } from '@/components/ui/button';

import type { SecretaryCockpitClassEntry } from './cockpitClassEntries';
import { useCheckInDismissalStore } from './checkInDismissalStore';

/** Dogs the class's check-in question asks about, here and in `ClassCheckInChoice`. */
export function waitingForCheckIn(
  entries: readonly SecretaryCockpitClassEntry[]
): SecretaryCockpitClassEntry[] {
  return entries.filter(entry => entry.notCheckedIn && entry.deskEditable);
}

/**
 * The class's check-in question, folded into one button in the class header (MYK9-2968), so the
 * entries keep the window on a laptop (MYK9-1989). Amber: a warning that is not blocking yet. The
 * button opens the full question above the entries; it is absent when there is nothing to ask.
 */
export function CheckInFoldButton({
  classId,
  entries,
  onOpen,
}: {
  classId: string;
  entries: readonly SecretaryCockpitClassEntry[];
  onOpen: () => void;
}) {
  const dismissed = useCheckInDismissalStore(state => state.dismissed.has(classId));
  const count = waitingForCheckIn(entries).length;
  if (count === 0 || dismissed) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="min-h-11 px-2.5 font-semibold text-warning hover:text-warning"
      onClick={onOpen}
    >
      {count} not checked in
    </Button>
  );
}
