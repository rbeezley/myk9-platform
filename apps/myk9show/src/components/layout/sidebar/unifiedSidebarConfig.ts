/**
 * Unified Sidebar Configuration Builder
 *
 * Builds a single SidebarConfig from the user's active roles.
 *
 * Order, top to bottom (MYK9-3561):
 * 1. Home (if SECRETARY, else if JUDGE), the show shortcuts, Ringside: one block
 * 2. Shows, Dogs, People, Clubs (never for exhibitor-only users)
 * 3. My Entries (if EXHIBITOR with other roles)
 * 4. Admin (if SITE_ADMIN)
 * 5. My Club (if CLUB_ADMIN; club-scoped links require context)
 * 6. Resources (if SITE_ADMIN; folds into the Admin rail menu)
 *
 * Exhibitor-only users get a simplified, role-agnostic sidebar.
 */

import {
  LayoutDashboard,
  House,
  Calendar,
  CalendarCheck,
  Users,
  Building2,
  FileText,
  Heart,
  Shield,
  ShieldCheck,
  HelpCircle,
  Landmark,
  Wallet,
  Radio,
  Search,
  Activity,
  LifeBuoy,
  Flag,
  Trash2,
  Pin,
} from 'lucide-react';
import { UserRole } from '@/types/auth-types';
import { isWizardSurface, isPathInWizardAllowlist } from '@/config/surface';
import type { SidebarConfig, NavGroup, NavItem, NavRailLink, NavRailMenu } from './types';
import {
  directoryItemsForRoles,
  hasAnyRole,
  hasExhibitorGroupRoles,
  isExhibitorOnlyRoles,
} from './directoryItems';
import { formatMonthDay, formatShowDateRange } from '@/lib/format/dates';
import { truncateRailTitle, type RailShow, type RailShowReason } from './currentShow';

export interface ClubContext {
  clubId: string;
  clubName: string;
}

/**
 * The permanent at-show entry point, shown for every role. It targets the
 * bare `/at-show` route, which resolves the user's live show and either
 * auto-jumps into it or offers a chooser (see RingsideEntryPage). A static link
 * works precisely because the destination — not the link — supplies the showId.
 */
const STAFF_RINGSIDE_NAV_ITEM: NavItem = {
  title: 'Ringside',
  href: '/at-show',
  icon: Radio,
  description: 'Step into the ring on show day',
};

const EXHIBITOR_SHOW_DAY_NAV_ITEM: NavItem = {
  title: 'Ringside',
  href: '/at-show',
  icon: Radio,
  description: 'Find check-in, run order, and show-day details',
};

// The rail folds the two longest sections into one labeled item each, so a
// secretary who is also club admin sees 9 rail items instead of 12, and a
// site admin 10 instead of 22 (docs/plan-sidebar-browse-pane.md, phase 1).
const ADMIN_RAIL_MENU: NavRailMenu = { id: 'admin', title: 'Admin', icon: Shield };
// Flag, not Building2: Building2 is the Clubs item's icon (directoryItems.ts).
const CLUB_RAIL_MENU: NavRailMenu = { id: 'club', title: 'My Club', icon: Flag };

export interface AdminNavBadges {
  /** Clubs waiting for approval (`useWaitingClubs`), shown on Onboarding when not zero. */
  clubsWaiting?: number | undefined;
}

/** Why a show is listed, in the words the sidebar uses. A pinned show says so in its heading. */
const SHOW_REASON: Record<RailShowReason, { word: string; icon: NavItem['icon'] }> = {
  today: { word: 'Today', icon: CalendarCheck },
  pinned: { word: 'Pinned', icon: Pin },
  next: { word: 'Next', icon: Calendar },
  finished: { word: 'Wrap Up', icon: CalendarCheck },
};

function showItem({ show, reason }: RailShow, firstPinned: boolean): NavItem {
  const short = truncateRailTitle(show.name);
  const dates = formatShowDateRange(show.startDate, show.endDate);
  const { word, icon } = SHOW_REASON[reason];
  const pinned = reason === 'pinned';
  const shortDate = formatMonthDay(show.startDate);
  const detail = dates ? `${word} · ${dates}` : word;
  return {
    title: show.name,
    ...(short === show.name ? {} : { railTitle: short }),
    // The full name with why and when, for hover and keyboard focus.
    tooltip: `${show.name}. ${detail}`,
    href: `/shows/${show.id}`,
    icon,
    description: detail,
    ...(shortDate ? { meta: shortDate } : {}),
    ...(pinned
      ? { compact: true, ...(firstPinned ? { heading: { title: word, icon } } : {}) }
      : { caption: word }),
  };
}

export function buildUnifiedSidebarConfig(
  userRoles: readonly UserRole[],
  clubContext?: ClubContext,
  railShows: readonly RailShow[] = [],
  adminBadges?: AdminNavBadges
): SidebarConfig {
  const groups: NavGroup[] = [];
  const hasSiteAdmin = hasAnyRole(userRoles, [UserRole.SITE_ADMIN]);
  const hasSecretaryRole = hasAnyRole(userRoles, [UserRole.SECRETARY]);
  const hasRingsideRole = hasAnyRole(userRoles, [
    UserRole.JUDGE,
    UserRole.SECRETARY,
    UserRole.CLUB_ADMIN,
    UserRole.CHAIRMAN,
    UserRole.STEWARD,
  ]);

  // Exhibitor-only users get a unified, plain-English sidebar
  const isExhibitorOnly = isExhibitorOnlyRoles(userRoles);

  if (isExhibitorOnly) {
    // Plain rail items (owner decision 2026-10-27, MYK9-1287): My Shows and My Dogs are
    // separate pages (no directory items). Find Shows is a rail item too (owner, 2026-12-31,
    // MYK9-3875), so a new exhibitor can look for a show without opening My Shows first.
    groups.push({
      title: '',
      items: [
        {
          title: 'My Shows',
          href: '/exhibitor/entries',
          icon: FileText,
          description: 'Your entries, dogs, and upcoming shows',
        },
        { title: 'My Dogs', href: '/dogs', icon: Heart },
        { title: 'Find Shows', href: '/shows', icon: Search },
      ],
    });
    groups.push({
      title: '',
      items: [
        {
          title: 'My Payments',
          href: '/exhibitor/payments',
          icon: Wallet,
          // Not "and receipts": receipts are entry-scoped and live on My Shows.
          // This page only links out to them, and its own header says so.
          description: 'Your balance and online entry payments',
        },
        // Ringside resolves the right showId at the destination (RingsideEntryPage),
        // so a static link is safe even though an exhibitor may have several
        // shows. Complements the context-aware <ShowTodayBanner> on MyEntriesPage.
        EXHIBITOR_SHOW_DAY_NAV_ITEM,
      ],
    });
  } else {
    // 1. Home, the show shortcuts and Ringside: the hub, the shows being worked, and their live
    // view. The shortcuts are ruled off as their own group (owner, 2026-12-24); with none to
    // show, Home and Ringside stay one block. A judge's home is their assignments page (MYK9-2878).
    const homeHref = hasSecretaryRole
      ? '/secretary/dashboard'
      : hasAnyRole(userRoles, [UserRole.JUDGE])
        ? '/judge/dashboard'
        : null;
    const firstPinned = railShows.findIndex(rail => rail.reason === 'pinned');
    const home: NavItem[] = homeHref ? [{ title: 'Home', href: homeHref, icon: House }] : [];
    const shows = railShows.map((rail, index) => showItem(rail, index === firstPinned));
    const ringside = hasRingsideRole ? [STAFF_RINGSIDE_NAV_ITEM] : [];
    for (const items of shows.length > 0 ? [home, shows, ringside] : [[...home, ...ringside]]) {
      if (items.length > 0) groups.push({ title: '', items });
    }

    // 2. The directories, one item each.
    const directoryItems = directoryItemsForRoles(userRoles);
    if (directoryItems.length > 0) groups.push({ title: '', items: directoryItems });

    // 3. My Entries, for an exhibitor with other roles. Always shown, entries or not: hiding it
    // until a first entry could not be kept fresh (MYK9-1491, removed in MYK9-1525).
    if (hasExhibitorGroupRoles(userRoles)) {
      groups.push({
        title: '',
        items: [{ title: 'My Entries', href: '/exhibitor/entries', icon: FileText }],
      });
    }

    // 6. Admin section, then My Club: the role-specific groups, in their long-standing order
    if (hasSiteAdmin) {
      groups.push({
        title: 'Admin',
        railMenu: ADMIN_RAIL_MENU,
        items: [
          {
            title: 'Dashboard',
            href: '/admin/dashboard',
            icon: LayoutDashboard,
          },
          {
            title: 'System Health',
            href: '/admin/health',
            icon: Activity,
            description: 'Deployment and data checks',
          },
          { title: 'Users', href: '/admin/users', icon: Users },
          {
            title: 'Role Requests',
            href: '/admin/role-requests',
            icon: ShieldCheck,
            description: 'Review elevated access',
          },
          {
            title: 'Onboarding',
            href: '/admin/onboarding',
            icon: Building2,
            description: 'Club onboarding requests',
            ...(adminBadges?.clubsWaiting ? { badge: String(adminBadges.clubsWaiting) } : {}),
          },
          {
            title: 'Roles & Permissions',
            href: '/admin/permissions',
            icon: Shield,
            description: 'Access control',
          },
          {
            title: 'Payments',
            href: '/admin/payouts',
            icon: Wallet,
            description: 'Platform fee + payout ledger',
          },
          {
            title: 'Deleted Items',
            href: '/admin/deleted-items',
            icon: Trash2,
            description: 'Restore records deleted by mistake',
          },
          {
            title: 'Sport Rules',
            href: '/admin/templates',
            icon: FileText,
            description: 'Seeded class rules by registry (read-only)',
          },
        ],
      });
    }

    // 7. My Club section. Stable account destinations remain available while
    // club-scoped routes wait for validated context.
    if (hasAnyRole(userRoles, [UserRole.CLUB_ADMIN])) {
      const myClubItems: NavItem[] = [
        {
          title: 'Members',
          href: '/club-admin/members',
          icon: Users,
        },
        {
          title: 'Payments',
          href: '/club-admin/payments',
          icon: Landmark,
          description: 'Bank account and show payouts',
        },
      ];

      if (clubContext) {
        myClubItems.unshift({
          title: 'Our Shows',
          href: `/shows?club=${clubContext.clubId}`,
          icon: Calendar,
          description: `Shows for ${clubContext.clubName}`,
        });
        myClubItems.push({
          title: 'Club Profile',
          href: `/clubs/${clubContext.clubId}`,
          icon: Building2,
        });
      }

      // With a validated club the rail item is a link to the club page (MYK9-1293); a menu that
      // never navigates reads as broken. Without one there is no page to open, so keep the menu.
      groups.push({
        title: 'My Club',
        ...(clubContext
          ? {
              railLink: {
                id: 'my-club',
                title: 'My Club',
                icon: Flag,
                href: `/clubs/${clubContext.clubId}`,
              } satisfies NavRailLink,
            }
          : { railMenu: CLUB_RAIL_MENU }),
        items: myClubItems,
      });
    }
  }

  // Keep secondary assistance links at the end so operational work remains
  // visually distinct, especially for admins who also hold club roles.
  if (hasSiteAdmin) {
    groups.push({
      title: 'Resources',
      railMenu: ADMIN_RAIL_MENU,
      items: [
        {
          title: 'Support',
          href: '/admin/support',
          icon: LifeBuoy,
          description: 'Customer ticket inbox',
        },
        {
          title: 'Help',
          href: '/admin/help',
          icon: HelpCircle,
          // Not "every page": the directory is hand-authored and excludes
          // redirect-only routes by design, and the page's own drift panel
          // lists whatever is uncatalogued.
          description: 'Page directory, grouped by role',
        },
      ],
    });
  }

  const isAdmin = hasAnyRole(userRoles, [UserRole.SITE_ADMIN]);

  // Dashboard href = first role-specific dashboard, or /shows for browse-only
  const dashboardHref = isAdmin
    ? '/admin/dashboard'
    : hasAnyRole(userRoles, [UserRole.SECRETARY])
      ? '/secretary/dashboard'
      : hasAnyRole(userRoles, [UserRole.CLUB_ADMIN])
        ? '/club-admin/members'
        : hasAnyRole(userRoles, [UserRole.EXHIBITOR])
          ? '/exhibitor/entries'
          : '/shows';

  // When the wizard surface is active, hide nav items that point at routes
  // the WizardSurfaceGate would 404. Site admins keep the full sidebar
  // because the gate already bypasses them. Empty groups are dropped so we
  // don't render orphan section headers.
  const filteredGroups: NavGroup[] =
    isWizardSurface && !isAdmin
      ? groups
          .map(group => ({
            ...group,
            items: group.items.filter(item => isPathInWizardAllowlist(item.href)),
          }))
          .filter(group => group.items.length > 0)
      : groups;

  return {
    groups: filteredGroups,
    dashboardHref,
  };
}
