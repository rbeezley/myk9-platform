import { useEffect, useState } from 'react';
import { replicatedEntriesTable } from '@/services/replication';
import { logger } from '@/services/LoggingService';
import { handlersFromShowEntries, type ShowHandlersByDog } from './autoAssignHandlers';

const READ_FAILED = 'Could not read this show’s entries for handler defaults';

/**
 * MYK9-2695: each dog's handler from its other entries on this show, read from the device's
 * entries replica (offline-first; the secretary's entry reads keep it current). `null` while the
 * read is in flight or when `enabled` is false, so the caller can wait before defaulting. A
 * failed read gives an empty map, so the owner stays the default.
 */
export function useShowHandlersByDog(showId: string, enabled: boolean): ShowHandlersByDog | null {
  const [state, setState] = useState<{ showId: string; handlers: ShowHandlersByDog } | null>(null);

  useEffect(() => {
    if (!enabled || !showId) return;
    let active = true;
    void replicatedEntriesTable
      .getByShowWithStatus(showId)
      .then(result => {
        if (!result.ok) logger.warn(READ_FAILED, 'registration', { showId });
        return handlersFromShowEntries(result.ok ? result.rows : []);
      })
      .catch((error: unknown) => {
        logger.warn(READ_FAILED, 'registration', { showId, error: String(error) });
        return handlersFromShowEntries([]);
      })
      .then(handlers => {
        if (active) setState({ showId, handlers });
      });
    return () => {
      active = false;
    };
  }, [showId, enabled]);

  if (!enabled) return null;
  return state?.showId === showId ? state.handlers : null;
}
