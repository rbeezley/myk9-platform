/**
 * The ringside menu's item list (MYK9-1508): pure, so the per-role contents and
 * the offline notices are unit-testable without rendering.
 *
 * Every item LINKS to a surface that already exists (the Account page, the show
 * page's Results tab, the Message Center, AskQ). Nothing here re-implements one.
 */
import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Dog,
  FileText,
  Info,
  KeyRound,
  LifeBuoy,
  LogOut,
  Medal,
  Settings,
} from 'lucide-react';
import { resolveClassListRoute } from '../atShowScoresheetRoutes';
import type { ClassListUp } from '../useClassListUp';
import { atShowSetupSheetPath } from '../setupSheetRegistries';
import { ringsideMenuExtensions } from './ringsideMenuExtensions';

export interface RingsideMenuContext {
  showId: string | undefined;
  /** May manage THIS show: the exact gate `ShowManagementSectionRoute` applies (`useShowManageScope`). */
  canManageShow: boolean;
  isOnline: boolean;
  /** A real account (not a passcode session). */
  hasAccount: boolean;
  /** The show row's nationals flag; null until the replicated row is read. */
  isNationals?: boolean | null;
  /** Judge, steward or secretary/admin on this show (`useIsStaffDogViewer`). */
  isStaff?: boolean;
  /**
   * The dog finder admits this viewer: `useDogViewerKind` is not null, the same
   * gate `AtShowDogsPage` applies, so the item and the page cannot disagree.
   */
  canFindDogs?: boolean;
  /**
   * The show has a judge setup cheat sheet (a registry with one; ASCA has none)
   * and the viewer is not exhibitor-only (MYK9-1078).
   */
  hasSetupSheet?: boolean;
  /** The list the menu was opened on; absent elsewhere, so no way back is listed. */
  screen?: RingsideMenuScreen;
  /** The class list's Up destination (`useClassListUp`), used on both lists. */
  showUp?: ClassListUp;
}

export type RingsideMenuScreen = 'classes' | 'entries';

export type RingsideMenuAction = 'announcements' | 'askq' | 'show-info' | 'enter-code' | 'sign-out';

export interface RingsideMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Route to open. */
  href?: string;
  /** A way back up (MYK9-3807): same as the header button, so no return bar. */
  isUp?: boolean;
  /** Route prefix the return bar stays visible under (see ringsideReturnStore). */
  returnScope?: string;
  action?: RingsideMenuAction;
  requiresConnection: boolean;
}

/** Extension point: a later item (for example the Nationals Leaderboard) supplies one of these. */
export interface RingsideMenuExtension {
  id: string;
  /** Return the item to show for this viewer, or null to hide it. */
  build: (context: RingsideMenuContext) => RingsideMenuItem | null;
}

export const OFFLINE_ITEM_NOTICE = 'Needs a connection';

/**
 * Where Results lives: the manager's page, or the show page's own tab. Show
 * Stats is a view inside that tab, so its menu item (owner decision 2026-11-07,
 * MYK9-1740) is the same URL plus the `resultsView=show-stats` param both tab
 * implementations already read. Until something is scored the tab has no Stats
 * view and shows the podium, so the link degrades to Results rather than failing.
 */
function resultsHref(context: RingsideMenuContext, showId: string): string {
  return context.canManageShow ? `/shows/${showId}/results` : `/shows/${showId}?tab=results`;
}

function statsHref(context: RingsideMenuContext, showId: string): string {
  const base = resultsHref(context, showId);
  return `${base}${base.includes('?') ? '&' : '?'}resultsView=show-stats`;
}

export function buildRingsideMenuItems(
  context: RingsideMenuContext,
  extensions: readonly RingsideMenuExtension[] = ringsideMenuExtensions
): RingsideMenuItem[] {
  const { showId } = context;
  const showScope = showId ? `/shows/${showId}` : null;
  const items: Array<RingsideMenuItem | null> = [
    // MYK9-3807 (owner 2026-12-30): the header's Up buttons stay; these repeat them.
    showId && context.screen === 'entries'
      ? {
          id: 'back-to-classes',
          label: 'Back to Classes',
          icon: ArrowLeft,
          href: resolveClassListRoute(showId),
          isUp: true,
          requiresConnection: false,
        }
      : null,
    context.screen && context.showUp
      ? {
          id: 'back-to-show',
          label: `Back to ${context.showUp.label}`,
          icon: ArrowLeft,
          href: context.showUp.to,
          isUp: true,
          requiresConnection: false,
        }
      : null,
    // MYK9-1697 (D2): the class list's two stacked buttons moved here. Both
    // pages live under /at-show and own their way back, like the leaderboard.
    showId && context.canFindDogs
      ? {
          id: 'find-dog',
          label: 'Find a dog',
          icon: Dog,
          href: `/at-show/${showId}/dogs`,
          returnScope: `/at-show/${showId}/dogs`,
          requiresConnection: false,
        }
      : null,
    showId && context.hasSetupSheet
      ? {
          id: 'setup-sheet',
          label: 'Judge setup cheat sheet',
          icon: FileText,
          href: atShowSetupSheetPath(showId),
          returnScope: atShowSetupSheetPath(showId),
          requiresConnection: false,
        }
      : null,
    {
      id: 'announcements',
      label: 'Messages & announcements',
      icon: Bell,
      action: 'announcements',
      requiresConnection: false,
    },
    // A passcode session has no account, so /account would bounce it to sign-in.
    context.hasAccount
      ? {
          id: 'settings',
          label: 'Settings',
          icon: Settings,
          href: '/account?section=appearance',
          returnScope: '/account',
          requiresConnection: false,
        }
      : null,
    // Every viewer gets Results. A non-manager admitted to ringside (judge, steward,
    // passcode) lands on the show page's tabbed view, whose Results tab applies the
    // release gate (MYK9-1544); the public landing is only for non-ringside visitors.
    showId && showScope
      ? {
          id: 'results',
          label: 'Results',
          icon: Medal,
          href: resultsHref(context, showId),
          returnScope: showScope,
          requiresConnection: true,
        }
      : null,
    showId && showScope
      ? {
          id: 'stats',
          label: 'Stats',
          icon: BarChart3,
          href: statsHref(context, showId),
          returnScope: showScope,
          requiresConnection: true,
        }
      : null,
    {
      id: 'show-info',
      label: 'Show info',
      icon: Info,
      action: 'show-info',
      requiresConnection: false,
    },
    {
      id: 'askq',
      label: 'Ask for help (AskQ)',
      icon: LifeBuoy,
      action: 'askq',
      requiresConnection: true,
    },
    // MYK9-3704: an account that is not working this show, asked to help today.
    context.hasAccount && !context.isStaff && !context.canManageShow
      ? {
          id: 'enter-code',
          label: 'Helping today? Enter a code',
          icon: KeyRound,
          action: 'enter-code',
          requiresConnection: true,
        }
      : null,
    ...extensions.map(extension => extension.build(context)),
    {
      id: 'sign-out',
      label: 'Sign out',
      icon: LogOut,
      action: 'sign-out',
      requiresConnection: false,
    },
  ];
  return items.filter((item): item is RingsideMenuItem => item !== null);
}

/** An online-only item while offline: it explains itself instead of failing. */
export function itemNeedsConnection(item: RingsideMenuItem, isOnline: boolean): boolean {
  return item.requiresConnection && !isOnline;
}
