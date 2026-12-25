/**
 * My Tools (MYK9-3255): the show tools a secretary starred, kept as tool ids only. Pure rules, kept
 * free of React and storage so each one is unit-tested on its own.
 *
 * A favorite is an action id from the show catalogue (`show-tool-check-in-desk`). It is saved for
 * the person, not the show, and resolved against whatever show is open: a tool the show does not
 * use, or one her role cannot use here, is left out of My Tools and stays saved.
 */

import type { AppAction } from '@/features/actions/actionRegistry';
import { SHOW_CATALOGUE_GROUPS, CLOSE_SHOW_GROUP_ID } from '@/features/actions/showToolsCatalogue';
import { MY_TOOLS_GROUP_ID } from './launcherModel';

export { MY_TOOLS_GROUP_ID };
/** The prefix that keeps each My Tools copy's cmdk value apart from its original row's. */
export const MY_TOOLS_HEADING = 'My Tools';
export const MY_TOOLS_VALUE_PREFIX = `${MY_TOOLS_GROUP_ID}:`;

/** The most ids kept, a guard against a damaged copy rather than a limit she meets. */
const MAX_SAVED = 100;
/** A catalogue id is short lowercase words joined by hyphens; anything else is never saved. */
const TOOL_ID = /^[a-z0-9-]{1,80}$/;

const ROUTINE_GROUPS: ReadonlySet<string> = new Set(
  SHOW_CATALOGUE_GROUPS.map(group => group.id).filter(id => id !== CLOSE_SHOW_GROUP_ID)
);

/**
 * Whether this action may be starred: a show tool from the routine groups. Close the show and any
 * destructive tool never may, whatever is added to the catalogue later, and neither may a tool her
 * role locks on this show: it never shows in My Tools here, so a star on it would only mislead (and
 * could unstar a favorite she keeps for shows she runs).
 */
export function isFavoriteEligible(
  action: Pick<AppAction, 'group' | 'destructive' | 'roleLocked'>
): boolean {
  return ROUTINE_GROUPS.has(action.group) && !action.destructive && !action.roleLocked;
}

/** The saved list: ids in the order she starred them, and when the list last changed (ms). */
export interface FavoritesRecord {
  ids: string[];
  changedAt: number;
}

/** The device copy adds whether the server has it yet, and whether she has ever starred a tool. */
export interface DeviceFavorites extends FavoritesRecord {
  pending: boolean;
  /** Set by the first star; the first-use tip never comes back after it. */
  starredOnce: boolean;
  /**
   * Starred before this device ever had a list: `ids` are additions to the account's list, not the
   * whole of it (MYK9-3574). Cleared once the two are settled.
   */
  unmerged?: true | undefined;
}

export const EMPTY_FAVORITES: DeviceFavorites = {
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
    if (typeof id === 'string' && TOOL_ID.test(id) && !seen.has(id)) seen.add(id);
    if (seen.size >= MAX_SAVED) break;
  }
  return [...seen];
}

/** A saved record read back from the server or the device, or null when it is not one. */
export function parseRecord(value: unknown): FavoritesRecord | null {
  if (!value || typeof value !== 'object') return null;
  const { ids, changedAt } = value as Record<string, unknown>;
  if (!Array.isArray(ids) || typeof changedAt !== 'number' || !Number.isFinite(changedAt)) {
    return null;
  }
  return { ids: cleanIds(ids), changedAt };
}

/**
 * Replays the stars and unstars made between `from` and `to` onto `onto`: for a star made while a
 * new device's additions were being merged into the account's list.
 */
export function replayChanges(
  onto: readonly string[],
  from: readonly string[],
  to: readonly string[]
): string[] {
  const kept = onto.filter(id => to.includes(id) || !from.includes(id));
  return cleanIds([...kept, ...to.filter(id => !from.includes(id))]);
}

/** Adds the id at the end, or removes it: the list keeps the order she starred in. */
export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id];
}

export interface ReconcileResult {
  device: DeviceFavorites;
  /** The list to send to the server, when this device holds the newer one. */
  push: FavoritesRecord | null;
}

/**
 * The newer list wins as a whole, except on a device that never had one: its stars are added to the
 * account's list. A device change the server has not accepted yet is pushed unless
 * the server's list changed later (another device starred meanwhile); otherwise the server's list
 * replaces the device copy. A server with no list keeps the device's.
 */
export function reconcileFavorites(
  device: DeviceFavorites,
  server: FavoritesRecord | null
): ReconcileResult {
  if (device.unmerged && server) {
    const merged = {
      ids: cleanIds([...server.ids, ...device.ids]),
      // Later than the account's, so other devices adopt it.
      changedAt: Math.max(device.changedAt, server.changedAt + 1),
    };
    return {
      device: { ...merged, pending: true, starredOnce: true },
      push: merged,
    };
  }
  if (device.pending && (!server || device.changedAt >= server.changedAt)) {
    // With no account list to add to, this device's list is the whole of it from here on.
    const { unmerged: _settled, ...settled } = device;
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

/**
 * The My Tools rows for the show on screen, in the order she starred them. `shown` is the list as
 * it stood when the menu opened, so a new star joins the block on the next open and nothing moves
 * under her pointer; a removal applies at once. A tool this show does not offer, or one her role
 * cannot use here, is left out and stays saved; one blocked for now stays, greyed, with its reason.
 */
export function resolveMyTools<A extends { id: string; roleLocked?: true | undefined }>(
  shown: readonly string[],
  current: readonly string[],
  actions: readonly A[]
): A[] {
  const live = new Set(current);
  const byId = new Map(actions.map(action => [action.id, action]));
  return shown.flatMap(id => {
    const action = byId.get(id);
    return live.has(id) && action && !action.roleLocked ? [action] : [];
  });
}

/** The words the confirmation line and the screen reader both use. */
export function favoriteChangeMessage(label: string, added: boolean): string {
  return added
    ? `${label} added to ${MY_TOOLS_HEADING}`
    : `${label} removed from ${MY_TOOLS_HEADING}`;
}

/** The name of the button beside the search field, for the highlighted tool. */
export function favoriteButtonLabel(label: string, starred: boolean): string {
  return starred
    ? `Remove “${label}” from ${MY_TOOLS_HEADING}`
    : `Add “${label}” to ${MY_TOOLS_HEADING}`;
}
