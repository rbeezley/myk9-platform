import { useEffect, useState, useSyncExternalStore } from 'react';
import { parseSeenIds, readSeenSnapshot, subscribeSeen } from './seenEntries';

/** True when the list holds an entry this device has not seen. */
export function useHasUnseenWhatsNew(): boolean {
  const seen = useSyncExternalStore(subscribeSeen, readSeenSnapshot);
  const [ids, setIds] = useState<readonly string[]>([]);

  // Loaded after first paint so the account menu does not put the list in the startup download.
  useEffect(() => {
    let mounted = true;
    void import('./entries').then(
      ({ WHATS_NEW_ENTRIES }) => {
        if (mounted) setIds(WHATS_NEW_ENTRIES.map(entry => entry.id));
      },
      () => {
        // A chunk that cannot load only costs the dot.
      }
    );
    return () => {
      mounted = false;
    };
  }, []);

  const seenIds = parseSeenIds(seen);
  return ids.some(id => !seenIds?.has(id));
}
