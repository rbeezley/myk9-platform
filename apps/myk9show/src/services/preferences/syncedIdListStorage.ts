/**
 * Device-first storage and account sync for a `syncedIdList` (MYK9-3255, MYK9-3563). Each person's
 * list is saved on this device under their own user id, so it works offline and two people sharing
 * a laptop each see their own; their account preferences carry it to their other devices.
 */
import { userPreferencesService } from '@/services/preferences/userPreferencesService';
import { enqueuePreferenceWrite } from '@/services/preferences/themeSync';
import {
  cleanIds,
  EMPTY_ID_LIST,
  parseRecord,
  reconcileIdList,
  type DeviceIdList,
  type MergeIds,
} from './syncedIdList';

type ListField = 'showToolFavorites' | 'pinnedShows';

interface SyncTarget {
  /** The list in memory, or null when another person's is loaded. */
  inMemory: () => DeviceIdList | null;
  /** Puts a settled list in memory; a no-op once another person is loaded. */
  apply: (list: DeviceIdList) => void;
  mergeIds?: MergeIds | undefined;
}

/** The `removed` field, left off when nothing was. */
function removedFrom(value: unknown): { removed?: string[] } {
  const removed = cleanIds(value);
  return removed.length > 0 ? { removed } : {};
}

export function createSyncedIdListStorage(storagePrefix: string, field: ListField) {
  const keyFor = (userId: string) => `${storagePrefix}:${userId}`;
  /** Users whose list has been read from the server this session. */
  const synced = new Set<string>();
  /** The newest queued sync per user, with the change time it is sending. */
  const running = new Map<string, { changedAt: number }>();

  function read(userId: string): DeviceIdList {
    try {
      const raw = localStorage.getItem(keyFor(userId));
      if (!raw) return EMPTY_ID_LIST;
      const parsed = JSON.parse(raw) as Partial<DeviceIdList>;
      const changedAt = typeof parsed.changedAt === 'number' ? parsed.changedAt : 0;
      return {
        ids: cleanIds(parsed.ids),
        changedAt: Number.isFinite(changedAt) ? changedAt : 0,
        pending: parsed.pending === true,
        starredOnce: parsed.starredOnce === true,
        ...(parsed.unmerged === true && { unmerged: true as const }),
        ...(parsed.unmerged === true && removedFrom(parsed.removed)),
      };
    } catch {
      return EMPTY_ID_LIST;
    }
  }

  function write(userId: string, list: DeviceIdList): void {
    try {
      localStorage.setItem(keyFor(userId), JSON.stringify(list));
    } catch {
      // Storage full or blocked: the in-memory list still applies this session.
    }
  }

  /**
   * The newer of this device's saved copy and the list in memory. Another tab may have saved a
   * newer list; storage that is full or blocked leaves only the copy in memory.
   */
  function freshest(userId: string, inMemory: DeviceIdList | null): DeviceIdList {
    const saved = read(userId);
    if (!inMemory || inMemory.changedAt < saved.changedAt) return saved;
    // Same list, but another tab has since sent it: its copy no longer marks them as additions.
    const sentElsewhere =
      inMemory.changedAt === saved.changedAt && inMemory.unmerged && !saved.unmerged;
    return sentElsewhere ? saved : inMemory;
  }

  /** Saves `ids` as this person's newest change, waiting to be sent. */
  function change(userId: string, from: DeviceIdList, ids: string[]): DeviceIdList {
    // No list has ever been saved here, so the account may hold one this must not replace.
    const unmerged = from.unmerged === true || from.changedAt === 0;
    const removed = cleanIds([...(from.removed ?? []), ...from.ids]).filter(
      id => !ids.includes(id)
    );
    const next: DeviceIdList = {
      ids,
      // Strictly later than anything this device saved before, even within one millisecond.
      changedAt: Math.max(Date.now(), from.changedAt + 1),
      pending: true,
      starredOnce: true,
      ...(unmerged && { unmerged: true as const }),
      ...(unmerged && removedFrom(removed)),
    };
    write(userId, next);
    return next;
  }

  /** Settles this device's list with the account's; throws, leaving the change pending. */
  function sync(userId: string, { inMemory, apply, mergeIds }: SyncTarget): Promise<void> {
    const run = { changedAt: freshest(userId, inMemory()).changedAt };
    running.set(userId, run);
    return enqueuePreferenceWrite(userId, async () => {
      const server = await userPreferencesService.loadPreferences(userId);
      const before = freshest(userId, inMemory());
      const account = parseRecord(server.data[field]);
      const { device, push } = reconcileIdList(before, account, mergeIds);
      // Once the account's list is merged in, this is a whole list: saved before it is sent, so a
      // removal holds even if the account gets it and the answer never comes back. With no account
      // list there is nothing merged yet, and a failed send must leave them as additions.
      if (before.unmerged && account) {
        write(userId, device);
        // The merged list is the one being sent, so it must not queue a second sync.
        run.changedAt = device.changedAt;
        apply(device);
      }
      if (push) {
        await userPreferencesService.updatePreferences(userId, { data: { [field]: push } });
      }
      synced.add(userId);
      // A change made while this ran is newer than anything settled here: it stays, still pending.
      const latest = freshest(userId, inMemory());
      // The account now holds these ids, so a newer copy is no longer only additions either.
      const { unmerged: _sent, removed: _removed, ...newer } = latest;
      const saved = latest.changedAt > device.changedAt ? newer : { ...device, pending: false };
      write(userId, saved);
      apply(saved);
    }).finally(() => {
      // A later queued sync keeps its own marker.
      if (running.get(userId) === run) running.delete(userId);
    });
  }

  /** Once a session, or with a change unsent; never a second time for the change being sent. */
  function needsSync(userId: string, list: DeviceIdList): boolean {
    const sending = running.get(userId)?.changedAt;
    if (sending === list.changedAt) return false;
    return list.pending || (!synced.has(userId) && sending === undefined);
  }

  /** Whether the account's list has been read this session. */
  const hasRead = (userId: string) => synced.has(userId);

  /** Test seam: forget which users were read this session. */
  function reset(): void {
    synced.clear();
    running.clear();
  }

  return { keyFor, read, freshest, change, sync, needsSync, hasRead, reset };
}
