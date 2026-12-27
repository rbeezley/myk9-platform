import { SHOW_SHELL_CHILD_SEGMENTS } from '@/routes/showManagementSections';
import type { ShowToolItem } from './showToolActions';
import {
  buildShowToolsCatalogue,
  SHOW_CATALOGUE_GROUPS,
  type ShowCatalogueGroupId,
} from './showToolsCatalogue';
import { buildCreateActions, type CreateViewer } from './createActions';

/**
 * THE registry of "what can I do from here" (MYK9-630).
 *
 * One ordered list per route context, resolved by a pure function so the app
 * header's Actions menu and the command palette read the SAME list and can
 * never disagree (Richard, 2026-09-17: "one place to go... always visible... if
 * an option is not relevant it would be grayed out").
 *
 * Two rules the shape encodes:
 * - An item that BELONGS to this context but is unavailable is returned with a
 *   one-line `disabledReason`. An item that does not belong is simply absent --
 *   never a grey row the viewer could never use.
 * - Every item is a LINK into the canonical surface, never a second
 *   implementation of it (CLAUDE.md, consolidate don't duplicate).
 */
/**
 * A named side effect the registry cannot perform itself, because it needs
 * React state the pure resolver has no access to. `useCurrentActions` binds
 * each one to a real callback; nothing else may invent a command.
 */
export type ActionCommand = 'edit-object' | 'page-export' | 'page-extra' | 'pick-entry-show';

/**
 * The objects whose DETAIL page owns an Edit panel (the show's own Edit is a
 * search-only link, because its shell is mounted by the router). A page tells the
 * header it is on screen and the viewer may edit it by registering one of these
 * (`usePageEditAction`), so the gate is the page's own -- the one its old Edit
 * button used -- and the header menu needs no second copy of it.
 */
export type EditableObjectKind = 'trial' | 'class' | 'club' | 'dog' | 'person';

/**
 * The menu's labelled sections, in the order they render (CRUD standard decision 6):
 * the detail page's own object, then the show it sits in, then the lists on screen, then
 * Create, which is the same on every page. Each section is headed by a name, never a
 * divider alone, so the viewer can tell what an item applies to.
 */
export const ACTION_GROUP_ORDER = [
  'page',
  ...SHOW_CATALOGUE_GROUPS.map(group => group.id),
  'list',
  'create',
] as const;
export type ActionGroupId = 'page' | ShowCatalogueGroupId | 'list' | 'create';

/** Resolved to a component by `actionIcons.ts`, so this module stays free of React. */
export type ActionIconName =
  | 'edit'
  | 'add-entry'
  | 'add-trial'
  | 'add-classes'
  | 'select-classes'
  | 'entry-forms'
  | 'premium'
  | 'export'
  | 'add-show'
  | 'add-dog'
  | 'add-person'
  | 'add-club'
  | 'photo'
  | 'status'
  | 'send'
  | 'authorize'
  | 'revoke'
  | 'close-out'
  | 'reports'
  | 'members'
  | 'payments'
  | 'tool'
  | 'check-in'
  | 'self-check-in'
  | 'access-codes'
  | 'message'
  | 'email-delivery'
  | 'volunteers'
  | 'lunch'
  | 'notes'
  | 'incident'
  | 'merge';

/**
 * One more thing a detail page lets this viewer do to its object, beyond Edit: Change Photo,
 * Suspend account, Authorize Club. These lived in a ⋮ on the page's hero card until CRUD
 * standard decision 6 gave every page action one home. The page owns the gate (it registers
 * only what this viewer may do) and the callback; the registry only places it.
 */
export interface PageExtraItem {
  /** Unique on the page ('photo', 'status'); the action id is `<kind>-<id>`. */
  id: string;
  label: string;
  icon: ActionIconName;
  /** Belongs here but is unavailable right now, with the one-line reason. */
  disabledReason?: string | undefined;
}

export interface PageObject {
  kind: EditableObjectKind;
  /**
   * Whether this viewer may edit the object. False keeps the page's other items (a person
   * the viewer may suspend but not edit) without offering an Edit that would be refused.
   */
  canEdit?: boolean | undefined;
  /**
   * Where "Add classes" goes, for a trial page whose viewer may add them. Absent
   * means no such action is offered (read-only viewer, or no show to open it on).
   */
  addClassesHref?: string | undefined;
  /** The page's other actions on its object, in the order they should appear. */
  extras?: readonly PageExtraItem[] | undefined;
}

export interface AppAction {
  id: string;
  label: string;
  /**
   * Where this action lives, for the items that ARE a destination. A
   * search-only value is allowed for actions that intentionally operate on the
   * viewer's current path.
   */
  href?: string;
  /**
   * Set instead of `href` when the action is a side effect rather than a
   * place. A hash link is NOT an acceptable stand-in: the router pushes a hash
   * without fragment navigation, so nothing scrolls and `:target` never
   * matches (MYK9-630 round 3 review).
   */
  command?: ActionCommand;
  /** Bound by `useCurrentActions` for `command` items; absent in the pure layer. */
  run?: () => void;
  /** Present when the item belongs here but the viewer cannot use it. */
  disabledReason?: string;
  /**
   * The `disabledReason` is the viewer's role, not the show's state right now (MYK9-3255): My Tools
   * hides such a favorite and keeps it saved, where a tool blocked for now stays, greyed.
   */
  roleLocked?: true;
  /**
   * A short second line under the label, only where the label is not self-explanatory
   * (MYK9-2754: Access codes, Select classes). Never shown on a greyed row, which carries its reason.
   */
  description?: string;
  /** Which labelled section of the menu this item sits in (CRUD standard decision 6). */
  group: ActionGroupId;
  /** One icon per action, the same in the header menu and the command palette. */
  icon: ActionIconName;
  destructive?: boolean;
  /** A short status pill shown after the label ("2 urgent"), never part of the search text. */
  badge?: string;
  /** `routine` draws the badge calm (secondary); absent is the alarming default. */
  badgeTone?: 'routine';
  /**
   * Search-only synonyms for the command palette, never displayed. For words a
   * user will type that the label deliberately does not carry (MYK9-672).
   */
  aliases?: readonly string[];
  /** Left out of the menu until the viewer types (MYK9-3660); search and My Tools still offer it. */
  typedOnly?: true;
}

export type ActionRouteContext =
  | {
      kind: 'show';
      showId: string;
      /**
       * Whether `ShowManagementShell` — the only thing that consumes
       * `?edit=true` — is mounted at this path. False on the show's SIBLING
       * routes (`/register`, `/trials/...`), which are not nested under
       * `/shows/:id` and so render no shell at all.
       */
      shellMounted: boolean;
      /** At `/shows/:id` itself, where Select classes lives; absent = no (MYK9-1338). */
      showHome?: boolean;
    }
  | { kind: 'global' };

export interface ActionViewer extends CreateViewer {
  /**
   * Holds the operational trial-secretary (or site-admin) role over this show.
   * Strictly narrower than `canManageShow`: a club admin manages the show's
   * lifecycle, but `/secretary/register/:showId` is gated on SECRETARY /
   * SITE_ADMIN (`routes/secretaryRoutes.tsx`), so mail-in entry is not theirs.
   */
  canOperateShow: boolean;
  /**
   * The show's status, when known. A completed or cancelled show is already closed out, so
   * "Close the show" is withheld rather than offered as a dead end.
   */
  showStatus?: string | undefined;
  /**
   * Whether the show's first day has arrived. `false` withholds "Close the show" (nothing to close
   * out before the show begins; its home is Results step 3). Unknown (`undefined`) keeps it, since
   * a row hidden by a missing date would be the worse mistake (MYK9-1727).
   */
  showStarted?: boolean | undefined;
  /** Set for a random-draw show (MYK9-3423): the catalogue adds its Random draw row. */
  draw?: { run: boolean } | undefined;
  /**
   * The detail page on screen, when its viewer may edit it. Registered by the page
   * itself so the gate is the one its Edit button used (MYK9-928).
   */
  pageObject?: PageObject | null | undefined;
  /**
   * Whole-list "Export CSV" actions the lists on screen registered (`usePageExportAction`), by
   * list id. They form the menu's list section.
   */
  pageExports?: ReadonlyArray<{ id: string }> | undefined;
  /**
   * What the page on screen registered (`useShowDeskToolsRegistration`): a badge or a reason for
   * a catalogue row, matched by tool id. It never adds or moves a row (MYK9-3055).
   */
  showTools?: readonly ShowToolItem[] | undefined;
  /** Show Desk tool ids a "This show uses..." switch has turned off: their rows are absent. */
  hiddenToolIds?: ReadonlySet<string> | undefined;
}

const SHOW_PATH = /^\/shows\/([^/]+)(?:\/|$)/;
const SECRETARY_REGISTER_PATH = /^\/secretary\/register\/([^/]+)(?:\/|$)/;

/**
 * Segments that sit where a show id sits but name no show. `/shows/new` and
 * `/shows/browse` are both real routes (`publicRoutes.tsx` redirects them into
 * the create-show wizard and the browse list), so without this they parsed as
 * `{ kind: 'show', showId: 'new' | 'browse' }` and the header offered seven
 * actions against a show that does not exist.
 *
 * Exported so `actionRegistry.routeSegments.test.ts` can check this list
 * against the REAL route tree and fail loudly when a new literal is added --
 * importing the route tree here would make the resolver anything but pure.
 */
export const NON_SHOW_ID_SEGMENTS = new Set(['new', 'browse']);

/**
 * The child segments of `/shows/:id`, i.e. the paths where
 * `ShowManagementShell` is mounted and can honour a `?edit=true` the viewer
 * arrives with. Read straight off the route model, so the six tabs, their
 * legacy redirect paths and `classes/:trialId[/create]` are all covered and a
 * seventh tab cannot be added to one list and not the other.
 *
 * Fail CLOSED: anything not listed is treated as shell-less and gets the
 * absolute link, which always works. `actionRegistry.routeSegments.test.tsx`
 * checks both halves against the real `PublicRoutes()` tree.
 */
export const SHELL_MOUNTED_CHILD_SEGMENTS = new Set<string>(SHOW_SHELL_CHILD_SEGMENTS);

/** `/shows/:id` itself, the home whose Overview hosts Select classes. */
const SHOW_HOME_PATH = /^\/shows\/[^/]+\/?$/;
const SHOW_CHILD_PATH = /^\/shows\/[^/]+(?:\/([^/]+))?/;

/**
 * Is the show management shell mounted at this path? `/shows/:id` itself and
 * its nested children yes; its siblings no.
 */
export function isShowShellMountedPath(pathname: string): boolean {
  const match = SHOW_CHILD_PATH.exec(pathname);
  if (!match) return false;
  const child = match[1];
  if (child === undefined || child === '') return true;
  return SHELL_MOUNTED_CHILD_SEGMENTS.has(child);
}

/**
 * The route context a pathname puts the viewer in. Pure, so both doors (header
 * menu and command palette) derive it identically and it is unit-testable
 * without a router.
 */
export function parseActionRouteContext(pathname: string): ActionRouteContext {
  for (const pattern of [SHOW_PATH, SECRETARY_REGISTER_PATH]) {
    const match = pattern.exec(pathname);
    const raw = match?.[1];
    if (!raw) continue;
    const showId = decodeURIComponent(raw);
    if (NON_SHOW_ID_SEGMENTS.has(showId)) return { kind: 'global' };
    return {
      kind: 'show',
      showId,
      shellMounted: isShowShellMountedPath(pathname),
      showHome: SHOW_HOME_PATH.test(pathname),
    };
  }
  return { kind: 'global' };
}

/**
 * A search-only href (`?edit=true`) resolved against the viewer's current
 * query string: the action's params are added to the ones already there, and
 * win a shared key. A bare `?edit=true` link replaced the whole query, so
 * Entry Management lost its queue, search and selection behind the edit panel
 * (MYK9-736 Codex review). Absolute hrefs pass through untouched.
 */
export function mergeSearchOnlyHref(href: string, currentSearch: string): string {
  if (!href.startsWith('?')) return href;
  const merged = new URLSearchParams(currentSearch);
  new URLSearchParams(href).forEach((value, key) => merged.set(key, value));
  return `?${merged.toString()}`;
}

/**
 * The Edit (and Add) item(s) for the detail page on screen. Edit is always the
 * first item; there is no page-level Edit button anywhere (MYK9-928).
 */
function buildPageObjectActions(pageObject: PageObject | null | undefined): AppAction[] {
  if (!pageObject) return [];
  const { kind } = pageObject;
  const actions: AppAction[] = [];
  if (pageObject.canEdit !== false) {
    actions.push({
      id: `${kind}-edit`,
      label: `Edit ${kind}`,
      command: 'edit-object',
      group: 'page',
      icon: 'edit',
    });
  }
  if (kind === 'trial' && pageObject.addClassesHref) {
    actions.push({
      id: 'trial-add-classes',
      label: 'Add classes',
      href: pageObject.addClassesHref,
      group: 'page',
      icon: 'add-classes',
    });
  }
  for (const extra of pageObject.extras ?? []) {
    actions.push({
      id: `${kind}-${extra.id}`,
      label: extra.label,
      command: 'page-extra',
      group: 'page',
      icon: extra.icon,
      ...(extra.disabledReason ? { disabledReason: extra.disabledReason } : {}),
    });
  }
  return actions;
}

/**
 * The ordered actions for one route context, already in `ACTION_GROUP_ORDER`. An empty list
 * means the header button is HIDDEN, not disabled.
 *
 * The detail page's own object comes first, then the show it sits in, then the lists on
 * screen, then Create. `groupActions` turns this flat list into the labelled sections.
 */
export function resolveActions(route: ActionRouteContext, viewer: ActionViewer): AppAction[] {
  const own = buildPageObjectActions(viewer.pageObject);
  // One "Add classes": a trial page's own (focused on that trial) replaces the show-wide one.
  const hasTrialAddClasses = own.some(action => action.id === 'trial-add-classes');
  const show = (
    route.kind === 'show' && viewer.canManageShow
      ? buildShowToolsCatalogue(
          route.showId,
          { showHome: route.showHome ?? false, shellMounted: route.shellMounted },
          viewer
        )
      : []
  ).filter(action => !(hasTrialAddClasses && action.id === 'show-add-classes'));
  const exports: AppAction[] = (viewer.pageExports ?? []).map(item => ({
    id: `page-export-${item.id}`,
    label: 'Export CSV',
    command: 'page-export',
    group: 'list',
    icon: 'export',
  }));
  return [...own, ...show, ...exports, ...buildCreateActions(route, viewer)];
}
