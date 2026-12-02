import { useEffect, useState } from 'react';
import { replicatedEntriesTable } from '@/services/replication';
import { ensureShowEntriesSynced } from '@/services/database/entries/requireShowEntriesSynced';
import { logger } from '@/services/LoggingService';
import { handlersFromShowEntries, type ShowHandlersByDog } from './autoAssignHandlers';

const READ_FAILED = 'Could not read this show’s entries for handler defaults';
const NO_SHOW_HANDLERS: ShowHandlersByDog = new Map();

/**
 * MYK9-2695: each dog's handler from its other entries on this show, read from the device's
 * entries replica (offline-first). Only once the show's entries have completed a sync on this
 * device (an online device gets one bounded sync first): a never-synced replica holds none or
 * some of them, and agreement among some is not agreement. Unsynced or unreadable gives an
 * empty map, so the owner stays the default.
 *
 * `null` while the read is in flight, so the caller can wait before defaulting. Staff only
 * (`enabled`): an exhibitor's own submit may name only the dog's owner or co-owner
 * (`submit_show_entries`), so a professional copied from another entry would refuse it. When
 * disabled it answers an empty map at once and reads nothing.
 */
export function useShowHandlersByDog(showId: string, enabled: boolean): ShowHandlersByDog | null {
  const [state, setState] = useState<{ showId: string; handlers: ShowHandlersByDog } | null>(null);

  useEffect(() => {
    if (!enabled || !showId) return;
    let active = true;
    void readShowHandlers(showId).then(handlers => {
      if (active) setState({ showId, handlers });
    });
    return () => {
      active = false;
    };
  }, [showId, enabled]);

  if (!enabled || !showId) return NO_SHOW_HANDLERS;
  return state?.showId === showId ? state.handlers : null;
}

async function readShowHandlers(showId: string): Promise<ShowHandlersByDog> {
  try {
    if (!(await ensureShowEntriesSynced(showId))) return NO_SHOW_HANDLERS;
    const result = await replicatedEntriesTable.getByShowWithStatus(showId);
    if (!result.ok) {
      logger.warn(READ_FAILED, 'registration', { showId });
      return NO_SHOW_HANDLERS;
    }
    return handlersFromShowEntries(result.rows);
  } catch (error) {
    logger.warn(READ_FAILED, 'registration', { showId, error: String(error) });
    return NO_SHOW_HANDLERS;
  }
}
