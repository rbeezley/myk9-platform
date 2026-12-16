import { useEffect, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { currentAuthUserId } from './placementOwner';
import {
  dismissPlacementNotice,
  ownsLocalPlacements,
  readLocalPlacements,
  subscribeLocalPlacements,
  type PlacementNotice,
} from './localPlacementStore';

function useClassNotices(showId: string, classId: string): PlacementNotice[] {
  const [notices, setNotices] = useState<PlacementNotice[]>([]);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void currentAuthUserId().then(userId => {
        if (cancelled) return;
        const state = readLocalPlacements(showId);
        setNotices(
          ownsLocalPlacements(state, userId) ? state.notices.filter(n => n.classId === classId) : []
        );
      });
    };
    refresh();
    const unsubscribe = subscribeLocalPlacements(showId, refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [showId, classId]);
  return notices;
}

/**
 * MYK9-3130: what changed when the server answered for a class this laptop placed on its own, or
 * a coin flip the server would not take. Kept until dismissed: the class may already be printed.
 */
export function PlacementNotices({ showId, classId }: { showId: string; classId: string }) {
  const notices = useClassNotices(showId, classId);
  if (notices.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="placement-notices">
      {notices.map(notice => (
        <Alert key={notice.id}>
          <AlertTitle>Placements changed after reconnecting</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>
              {notice.className} was placed on this laptop. If you printed it, check these against
              the sheet.
            </p>
            <ul className="list-disc pl-5">
              {notice.lines.map(line => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() =>
                void currentAuthUserId().then(id => dismissPlacementNotice(showId, notice.id, id))
              }
            >
              Got it
            </Button>
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
