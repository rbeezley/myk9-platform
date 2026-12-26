/**
 * A short list of ids one person keeps on every device (My Tools, pinned shows). Pure rules, kept
 * free of React and storage so each one is unit-tested on its own.
 */

/** The most ids kept, a guard against a damaged copy rather than a limit anyone meets. */
const MAX_SAVED = 100;
/** Catalogue ids and uuids: short lowercase words joined by hyphens; anything else is never saved. */
const SAFE_ID = /^[a-z0-9-]{1,80}$/;

/** The saved list: ids in the order they were added, and when the list last changed (ms). */
export interface IdListRecord {
  ids: string[];
  changedAt: number;
}

/** The device copy adds whether the server has it yet, and whether anything was ever added. */
export interface DeviceIdList extends IdListRecord {
  pending: boolean;
  /** Set by the first add. */
  starredOnce: boolean;
  /**
   * Added before this device ever had a list: `ids` are additions to the account's list, not the
   * whole of it (MYK9-3574). Cleared once the two are settled.
   */
  unmerged?: true | undefined;
  /** Removed while unmerged, so joining the account's list does not bring them back. */
  removed?: string[] | undefined;
}

export const EMPTY_ID_LIST: DeviceIdList = {
  ids: [],
  changedAt: 0,
  pending: false,
  starredOnce: false,
};

/** The ids worth keeping from untrusted input, in order, once each. */
export function cleanIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id === 'string' && SAFE_ID.test(id) && !seen.has(id)) seen.add(id);
    if (seen.size >= MAX_SAVED) break;
  }
  return [...seen];
}

/** A saved record read back from the server or the device, or null when it is not one. */
export function parseRecord(value: unknown): IdListRecord | null {
  if (!value || typeof value !== 'object') return null;
  const { ids, changedAt } = value as Record<string, unknown>;
  if (!Array.isArray(ids) || typeof changedAt !== 'number' || !Number.isFinite(changedAt)) {
    return null;
  }
  return { ids: cleanIds(ids), changedAt };
}

interface ReconcileResult {
  device: DeviceIdList;
  /** The list to send to the server, when this device holds the newer one. */
  push: IdListRecord | null;
}

/** How a device's unmerged additions join the account's list; the account's ids come first. */
export type MergeIds = (account: readonly string[], device: readonly string[]) => string[];

export const unionIds: MergeIds = (account, device) => cleanIds([...account, ...device]);

/**
 * The newer list wins as a whole, except on a device that never had one: its ids are added to the
 * account's list. A device change the server has not accepted yet is pushed unless the server's
 * list changed later (another device changed it meanwhile); otherwise the server's list replaces
 * the device copy. A server with no list keeps the device's.
 */
export function reconcileIdList(
  device: DeviceIdList,
  server: IdListRecord | null,
  mergeIds: MergeIds = unionIds
): ReconcileResult {
  if (device.unmerged && server) {
    const merged = {
      ids: mergeIds(
        server.ids.filter(id => !device.removed?.includes(id)),
        device.ids
      ),
      // Later than both, so other devices and this one's other tabs adopt it.
      changedAt: Math.max(device.changedAt, server.changedAt) + 1,
    };
    return {
      device: { ...merged, pending: true, starredOnce: true },
      push: merged,
    };
  }
  if (device.pending && (!server || device.changedAt >= server.changedAt)) {
    // With no account list to add to, this device's list is the whole of it from here on.
    const { unmerged: _settled, removed: _removed, ...settled } = device;
    return { device: settled, push: { ids: device.ids, changedAt: device.changedAt } };
  }
  if (!server || server.changedAt <= device.changedAt) {
    return { device: { ...device, pending: false }, push: null };
  }
  return {
    device: {
      ids: server.ids,
      changedAt: server.changedAt,
      pending: false,
      starredOnce: device.starredOnce || server.ids.length > 0,
    },
    push: null,
  };
}
