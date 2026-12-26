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

export {
  cleanIds,
  parseRecord,
  EMPTY_ID_LIST as EMPTY_FAVORITES,
  reconcileIdList as reconcileFavorites,
  type DeviceIdList as DeviceFavorites,
  type IdListRecord as FavoritesRecord,
} from '@/services/preferences/syncedIdList';

/** Adds the id at the end, or removes it: the list keeps the order she starred in. */
export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id];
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
