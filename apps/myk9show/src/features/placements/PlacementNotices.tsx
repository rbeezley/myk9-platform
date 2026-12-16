import { useEffect, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  dismissPlacementNotice,
  readLocalPlacements,
  subscribeLocalPlacements,
  type PlacementNotice,
} from './localPlacementStore';

function useClassNotices(showId: string, classId: string): PlacementNotice[] {
  const read = () => readLocalPlacements(showId).notices.filter(n => n.classId === classId);
  const [notices, setNotices] = useState(read);
  useEffect(() => {
    const refresh = () =>
      setNotices(readLocalPlacements(showId).notices.filter(n => n.classId === classId));
    refresh();
    return subscribeLocalPlacements(showId, refresh);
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
              onClick={() => dismissPlacementNotice(showId, notice.id)}
            >
              Got it
            </Button>
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
