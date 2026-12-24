/**
 * Shared types for role-based sidebar navigation.
 *
 * Built by buildUnifiedSidebarConfig; rendered by RoleSidebar (drawer) and RailNav (rail).
 */

import type React from 'react';

export interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  description?: string;
  badge?: string;
  /**
   * Short label for the desktop rail when `title` cannot fit in two short
   * lines (a show's name). The full title stays in the accessible name.
   */
  railTitle?: string;
  /** Hover text for the rail link, set only where the visible label is shortened. */
  tooltip?: string;
  /** Rail only: muted word above the label, saying why a show is listed ("Next Show"). */
  caption?: string;
  /** Rail only: muted short date under the label, to tell similar show names apart. */
  meta?: string;
  /** Draws this heading above the item, once for a run of items (the pinned shows). */
  heading?: { title: string; icon: React.ComponentType<{ className?: string }> };
  /** Rail only: no icon, because the heading above carries it. */
  compact?: boolean;
}

/**
 * Folds a group into one rail item that opens a labeled panel of its pages.
 * Groups sharing an `id` fold into the same item, at the first one's position.
 */
export interface NavRailMenu {
  id: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}

/**
 * Folds a group into one rail link to a fixed page, current on any of the group's items
 * (My Club: the club page).
 */
export interface NavRailLink {
  id: 'my-club';
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
  railMenu?: NavRailMenu;
  railLink?: NavRailLink;
}

export interface SidebarConfig {
  /** Navigation groups with items */
  groups: NavGroup[];
  /** The dashboard route for this role (used for exact-match active detection) */
  dashboardHref: string;
}
