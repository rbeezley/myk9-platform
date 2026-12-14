/**
 * Which shows an exhibitor's device keeps armbands and judge assignments for (MYK9-3018).
 *
 * An exhibitor can read the armbands and judge assignments of every published show, so the
 * background pass pulled them all. A device that holds no staff role now keeps only the shows the
 * person ATTENDS: shows they opened while online, work at (ringside), or name in their own entries
 * read, remembered per account so they stay available offline. Opening any other show loads it
 * (`loadAttendedShowData`).
 *
 * Staff (secretary, judge, club admin, chairman, steward, site admin) are never filtered, and
 * neither is a device whose roles are not known yet: unresolved is its own state and fails open
 * to the old behaviour. Like the past-show filter, the exclusion has to match in three places or
 * the engine reads the gap as a partial replica and forces a full sync every pass: the server
 * fetch, the server row count, and the device's own scope (`filterLocalRows`). All three read ONE
 * `AttendedShowsFilter`, resolved once per sync pass.
 *
 * Past 150 shows the list no longer fits a request URL, so there is no filter (fail open).
 */
import { UserRole } from '@/types/auth-types';
import { features } from '@/config/features';

export const MAX_ATTENDED_SHOW_IDS = 150;
/** Matches no row: lets a filtered query ask for "no shows" without an empty IN list. */
export const NO_SHOW_ID = '00000000-0000-0000-0000-000000000000';

const STAFF_ROLES: readonly UserRole[] = [
  UserRole.SITE_ADMIN,
  UserRole.SECRETARY,
  UserRole.JUDGE,
  UserRole.CLUB_ADMIN,
  UserRole.CHAIRMAN,
  UserRole.STEWARD,
];
const OPENED_KEY = 'myk9:attendedShowsOpened:';
const LOADED_KEY = 'myk9:attendedShowsLoaded:';
const COMMITTED_KEY = 'myk9:attendedShowsCommitted:';

export interface AttendedShowsFilter {
  showIds: ReadonlySet<string>;
}

interface Account {
  authUserId: string;
  roles: readonly UserRole[];
}

let account: Account | null = null;

/** Set by the app once the signed-in account and its roles are known; null on sign-out. */
export function setSyncAccount(next: Account | null): void {
  account = next;
}

/** True only for a signed-in account whose roles are known and include no staff role. */
export function isExhibitorOnlyAccount(): boolean {
  if (!features.replicationAttendedShowsOnly || !account) return false;
  if (account.roles.length === 0) return false;
  return !account.roles.some(role => STAFF_ROLES.includes(role));
}

function readIds(key: string): Set<string> | null {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw === null || raw === undefined) return null;
    const parsed: unknown = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return null;
  }
}

/** Kept in memory too, so a browser that blocks or fills its storage still keeps this session's shows. */
const memory = new Map<string, Set<string>>();

function writeIds(key: string, ids: ReadonlySet<string> | null): void {
  if (ids === null) memory.delete(key);
  else memory.set(key, new Set(ids));
  try {
    if (ids === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Storage blocked or full: the in-memory copy above carries this session.
  }
}

function readKnownIds(key: string): Set<string> | null {
  const stored = readIds(key);
  const kept = memory.get(key);
  if (stored === null && !kept) return null;
  return new Set([...(stored ?? []), ...(kept ?? [])]);
}

/** Shows this account attends: opened online, worked at, or named in its own entries read. */
export function getOpenedShowIds(): ReadonlySet<string> {
  return account ? (readKnownIds(OPENED_KEY + account.authUserId) ?? new Set()) : new Set();
}

/** Shows whose armbands AND judge assignments this account's device has downloaded for. */
export function getLoadedShowIds(): ReadonlySet<string> {
  return account ? (readKnownIds(LOADED_KEY + account.authUserId) ?? new Set()) : new Set();
}

export function markShowLoaded(showId: string): void {
  if (!account) return;
  const loaded = new Set(getLoadedShowIds());
  loaded.add(showId);
  writeIds(LOADED_KEY + account.authUserId, loaded);
}

/**
 * Remember shows this account attends: one it opened, the show it is working at, or a show its own
 * entries are in (the account-level My Entries read). The next background pass backfills them.
 */
export function rememberOpenedShows(showIds: Iterable<string>): void {
  if (!account) return;
  const opened = new Set(getOpenedShowIds());
  const before = opened.size;
  for (const id of showIds) if (id) opened.add(id);
  if (opened.size !== before) writeIds(OPENED_KEY + account.authUserId, opened);
}

export function rememberOpenedShow(showId: string): void {
  rememberOpenedShows([showId]);
}

export function resetAttendedShowsForTests(): void {
  account = null;
  memory.clear();
}

/**
 * The shows this exhibitor attends, or null when nothing is left out (a scoped pass, a staff or
 * unresolved account, the flag off, or more shows than a request URL carries).
 */
export async function getAttendedShowsFilter(): Promise<AttendedShowsFilter | null> {
  if (!isExhibitorOnlyAccount()) return null;
  const ids = getOpenedShowIds();
  if (ids.size > MAX_ATTENDED_SHOW_IDS) return null;
  return { showIds: ids };
}

/** The `show_id` values a filtered query asks for (never empty). */
export function attendedIdList(filter: AttendedShowsFilter): string[] {
  return filter.showIds.size > 0 ? [...filter.showIds] : [NO_SHOW_ID];
}

/** Keep a local row of this table's scope: every show, or (when filtered) the attended ones. */
export function keepsShow(
  showId: string | null | undefined,
  filter: AttendedShowsFilter | null
): boolean {
  if (!filter) return true;
  return Boolean(showId && filter.showIds.has(showId));
}

/**
 * True when this table's last successful unscoped pass held fewer shows than the current one (a
 * show was entered or opened) or was filtered and this pass is not. Those rows carry old
 * timestamps, so the incremental watermark would never fetch them: the caller runs ONE full
 * sync, then commits.
 */
export function attendedScopeGrew(table: string, current: AttendedShowsFilter | null): boolean {
  if (!account) return false;
  const committed = readKnownIds(COMMITTED_KEY + account.authUserId + ':' + table);
  if (committed === null) return false; // never filtered: everything is already held
  if (!current) return true;
  for (const id of current.showIds) if (!committed.has(id)) return true;
  return false;
}

/** Remember what a successful unscoped pass kept (null: everything). */
export function commitAttendedScope(table: string, current: AttendedShowsFilter | null): void {
  if (!account) return;
  writeIds(COMMITTED_KEY + account.authUserId + ':' + table, current ? current.showIds : null);
}
