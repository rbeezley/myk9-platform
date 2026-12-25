import { useRef, useState } from 'react';
import { readStoredCheckInFacts } from '@/services/show-day/checkInStatus';
import { canUndoCheckIn } from './canUndoCheckIn';
import type { useCheckInDeskActions } from './useCheckInDeskActions';

interface UndoOffer {
  subject: string;
  ids: readonly string[];
}

/**
 * The desk's one Undo (MYK9-3588): the check-in just made, and only as far as it still stands.
 * Each run is read as it is stored now, not as the screen last drew it, because ringside may have
 * moved it on since (the same rule as the Show Desk's Undo, MYK9-2829).
 */
export function useCheckInDeskUndo(
  setStatus: ReturnType<typeof useCheckInDeskActions>['setStatus'],
  say: (line: string) => void
) {
  const [offer, setOffer] = useState<UndoOffer | null>(null);
  const running = useRef(false);

  const undo = async () => {
    if (!offer || running.current) return;
    running.current = true;
    const started = offer;
    const { subject, ids } = started;
    const reads = await Promise.allSettled(ids.map(id => readStoredCheckInFacts(id)));
    const undoable: string[] = [];
    const unread: string[] = [];
    reads.forEach((read, index) => {
      if (read.status === 'rejected') unread.push(ids[index]!);
      else if (canUndoCheckIn(read.value)) undoable.push(ids[index]!);
    });
    const changed = ids.length - undoable.length - unread.length;
    let left = unread;
    if (undoable.length === 0) {
      say(
        unread.length > 0
          ? `Couldn't undo the check-in for ${subject}. Try again.`
          : `Nothing to undo for ${subject}: the runs have changed since check-in.`
      );
    } else {
      const line =
        changed > 0
          ? `Check-in undone for ${subject}, except ${changed} ${changed === 1 ? 'run' : 'runs'} changed since.`
          : `Check-in undone for ${subject}.`;
      const applied = await setStatus(subject, undoable, 'no-status', line);
      left = [...unread, ...undoable.filter(id => !applied.includes(id))];
    }
    // A check-in made while this was running has its own offer; leave that one alone.
    const next = left.length > 0 ? { subject, ids: left } : null;
    setOffer(current => (current === null || current === started ? next : current));
    running.current = false;
  };

  return { offer, setOffer, undo };
}
