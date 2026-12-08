/**
 * Pure helper functions for UserManagementPage.
 *
 * Scope note: the page's only data source is the `get_admin_user_list` RPC
 * (migration 066), which returns id / name / email / phone / status / roles /
 * created_at / updated_at / last_sign_in_at / deleted_at. Club affiliations and
 * membership IDs are NOT returned, so nothing here may filter or sort on them —
 * a filter over an always-undefined field silently empties the table.
 */

import type { User } from '@/types/user-types';
import type { UserRole as UserRoleType } from '@/types/user-types';
import type { AdminUser } from '@/hooks/queries/useUsersQuery';
import type { UserFilter, UserSort } from './UserManagementPage.types';
import { personDeleteDetail } from '@/features/delete';
import { getLeadRole } from '@/components/admin/users/UserTable/utils';

/** End of the day, so "created before Jul 3" includes everything on Jul 3. */
function endOfDay(date: Date): number {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

const DAY_MS = 86_400_000;

/**
 * Does this sign-in timestamp fall in the login bucket? `lastSignInAt` exists
 * only on the admin roster rows (AdminUser); a plain User reads as never.
 */
export function matchesLoginFilter(
  lastSignInAt: string | null | undefined,
  login: UserFilter['login'],
  now: number
): boolean {
  if (login === 'all') return true;
  const signedIn = lastSignInAt ? new Date(lastSignInAt).getTime() : NaN;
  if (login === 'never') return Number.isNaN(signedIn);
  if (Number.isNaN(signedIn)) return false;
  const ageDays = (now - signedIn) / DAY_MS;
  return login === 'recent30' ? ageDays <= 30 : ageDays >= 90;
}

/**
 * Everything one row is searchable by, lower-cased and whitespace-collapsed.
 *
 * The full name is included as its own phrase because that is what the table
 * renders — testing the whole query against firstName and lastName separately
 * meant the exact displayed name ("Test Secretary") matched neither field and
 * emptied the roster, while "Secretary" alone worked (MYK9-397). Phone is kept
 * verbatim (formatting and all), matching what the row shows.
 */
function searchHaystack(user: User): string {
  const first = user.firstName ?? '';
  const last = user.lastName ?? '';
  return [`${first} ${last}`, first, last, user.email ?? '', user.phone ?? '']
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filter users based on search term and filter settings.
 *
 * Search covers the fields the table actually renders: name, email, phone.
 * Every whitespace-separated token must appear somewhere in the row's
 * searchable text — ANDed, so a second word narrows the list instead of
 * broadening it.
 */
export function filterUsers<T extends User>(
  users: T[],
  searchTerm: string,
  filters: UserFilter,
  now: number = Date.now()
): T[] {
  // Removed people only with "Removed users" on. The roster query already
  // drops them otherwise, but the view and option counts reuse this function
  // over a roster that may include them — pressing a view turns the option off,
  // so its count must too (Codex P2).
  let filtered = filters.showDeleted ? users : users.filter(user => !user.deletedAt);

  // Apply search filter
  const tokens = searchTerm.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length > 0) {
    filtered = filtered.filter(user => {
      const haystack = searchHaystack(user);
      return tokens.every(token => haystack.includes(token));
    });
  }

  // Apply role filter
  if (filters.role !== 'all') {
    filtered = filtered.filter(user => user.roles?.includes(filters.role as UserRoleType));
  }

  // Apply status filter
  if (filters.status !== 'all') {
    filtered = filtered.filter(user => user.status === filters.status);
  }

  // Apply sign-in recency
  if (filters.login !== 'all') {
    filtered = filtered.filter(user =>
      matchesLoginFilter((user as Partial<AdminUser>).lastSignInAt, filters.login, now)
    );
  }

  // Apply created-date range. `start` is used exactly, not rounded down to
  // its calendar day — the calendar-picker chip always hands back local
  // midnight already, but a rolling window's cutoff (userListViews' "New,
  // last 7 days") lands mid-day, and rounding it down would silently widen
  // the window by up to a day (MYK9-837 Codex finding).
  const { start, end } = filters.dateRange;
  if (start) {
    const from = start.getTime();
    filtered = filtered.filter(user => !!user.createdAt && user.createdAt.getTime() >= from);
  }
  if (end) {
    const to = endOfDay(end);
    filtered = filtered.filter(user => !!user.createdAt && user.createdAt.getTime() <= to);
  }

  return filtered;
}

/**
 * Sort value for a column id. Must mirror the table's `accessorFn`s — the table
 * reports which column is sorted, but the page owns the sort so it applies to
 * the whole filtered set rather than only the visible page.
 */
function sortValue(user: AdminUser, columnId: string): string {
  switch (columnId) {
    case 'name':
      return `${user.firstName || ''} ${user.lastName || ''}`.trim().toLowerCase();
    case 'email':
      return user.email?.toLowerCase() ?? '';
    case 'role':
      // Same lead-role calculation as the Roles badge (UserTable/columns.tsx),
      // so sorting never orders a row by a role the admin can't see (MYK9-837).
      return getLeadRole(user.roles) ?? '';
    case 'lastLogin':
      return user.lastSignInAt ?? '';
    case 'status':
      return user.status ?? 'active';
    default:
      return '';
  }
}

/**
 * Sort the full filtered list before pagination slices it.
 *
 * Sorting inside the table would only reorder the 25 rows already on screen,
 * which silently misreports "oldest login" on any multi-page list.
 */
export function sortUsers(users: AdminUser[], sort: UserSort | null): AdminUser[] {
  if (!sort) return users;
  const direction = sort.desc ? -1 : 1;
  return [...users].sort((a, b) => {
    const left = sortValue(a, sort.id);
    const right = sortValue(b, sort.id);
    if (left === right) return 0;
    // Blanks ("Never" logged in, no email) sort last in both directions so they
    // never crowd out the rows the admin is looking for.
    if (left === '') return 1;
    if (right === '') return -1;
    return left < right ? -direction : direction;
  });
}

/**
 * Calculate role distribution statistics from a list of users.
 */
export function calculateRoleStats(users: User[]): Record<string, number> {
  const stats: Record<string, number> = {};
  users.forEach(user => {
    user.roles?.forEach(role => {
      stats[role] = (stats[role] || 0) + 1;
    });
  });
  return stats;
}

/**
 * One CSV cell, quoted and defused. User-supplied names/emails can start with
 * `=`, `+`, `-` or `@`, which spreadsheet apps execute as formulas on open —
 * a tab prefix makes them inert text without changing how the value reads.
 */
export function escapeCsvCell(value: string): string {
  const defused = /^[=+\-@]/.test(value) ? `\t${value}` : value;
  return `"${defused.replace(/"/g, '""')}"`;
}

/**
 * Export filtered users as a CSV download.
 */
export function exportUsersCSV(filteredUsers: User[]): void {
  const csvRows = [
    ['Email', 'First Name', 'Last Name', 'Roles'].join(','),
    ...filteredUsers.map(u =>
      [u.email ?? '', u.firstName ?? '', u.lastName ?? '', (u.roles ?? []).join(';')]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `users-export-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** The panel's "Delete person" option for the person on screen. */
export function personDeleteOption(user: User, name: string) {
  return {
    kind: 'person' as const,
    objectLabel: 'person',
    targets: [
      { id: user.id, name, detail: personDeleteDetail({ email: user.email, town: user.city }) },
    ],
  };
}
