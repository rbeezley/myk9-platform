import { useEffect } from 'react';
import { useShowLiveSync } from '@/features/show-live-sync/useShowLiveSync';

/**
 * MYK9-3833: keeps the show's entries arriving while the paper scoresheet is open. Without a
 * mounted show the provider never downloads them, so a pull or a score from another device
 * stayed unseen, and a saved score kept an old version the server refused.
 */
export function usePaperLiveSync(showId: string | undefined): void {
  useShowLiveSync(showId);
  // Changes made before this page opened are not left waiting for the next poll.
  useEffect(() => {
    if (!showId) return;
    window.dispatchEvent(
      new CustomEvent('replication:sync-requested', {
        detail: { targets: [{ name: 'entries', scopeId: showId }] },
      })
    );
  }, [showId]);
}
