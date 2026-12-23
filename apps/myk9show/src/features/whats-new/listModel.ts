import { USER_ROLE_HIERARCHY, UserRole } from '@/types/auth-types';
import type { WhatsNewAudience, WhatsNewEntry } from './entries';

/** Entries older than this, counted from the newest one, wait behind "Show older changes". */
export const RECENT_WINDOW_DAYS = 30;
/** On a first visit, only the last week is marked New: marking everything would say nothing. */
export const FIRST_VISIT_NEW_DAYS = 7;

export const AUDIENCES: readonly { id: WhatsNewAudience; heading: string; jump: string }[] = [
  { id: 'secretary', heading: 'For secretaries', jump: 'Secretaries' },
  { id: 'exhibitor', heading: 'For exhibitors', jump: 'Exhibitors' },
  { id: 'judge', heading: 'For judges and stewards', jump: 'Judges and stewards' },
];

// Club admins and chairmen have no section of their own.
const ROLE_AUDIENCE: Partial<Record<UserRole, WhatsNewAudience>> = {
  [UserRole.SITE_ADMIN]: 'secretary',
  [UserRole.SECRETARY]: 'secretary',
  [UserRole.JUDGE]: 'judge',
  [UserRole.STEWARD]: 'judge',
  [UserRole.EXHIBITOR]: 'exhibitor',
};

/** The reader's own section first, taken from their highest role; the others keep their order. */
export function audiencesFor(roles: readonly UserRole[]): typeof AUDIENCES {
  const own = USER_ROLE_HIERARCHY.filter(role => roles.includes(role))
    .map(role => ROLE_AUDIENCE[role])
    .find(audience => audience !== undefined);
  return [...AUDIENCES].sort((a, b) => Number(b.id === own) - Number(a.id === own));
}

const DAY_MS = 86_400_000;

function daysBefore(entry: WhatsNewEntry, newest: string): number {
  return (Date.parse(newest) - Date.parse(entry.date)) / DAY_MS;
}

function newestDate(entries: readonly WhatsNewEntry[]): string {
  return entries.reduce((latest, entry) => (entry.date > latest ? entry.date : latest), '');
}

export function newEntryIds(
  entries: readonly WhatsNewEntry[],
  seen: ReadonlySet<string> | null
): ReadonlySet<string> {
  const newest = newestDate(entries);
  const isNew = seen
    ? (entry: WhatsNewEntry) => !seen.has(entry.id)
    : (entry: WhatsNewEntry) => daysBefore(entry, newest) < FIRST_VISIT_NEW_DAYS;
  return new Set(entries.filter(isNew).map(entry => entry.id));
}

/** Newest first; `older` entries are dropped unless asked for or still unseen. */
export function visibleEntries(
  entries: readonly WhatsNewEntry[],
  newIds: ReadonlySet<string>,
  showOlder: boolean
): WhatsNewEntry[] {
  const newest = newestDate(entries);
  return entries
    .filter(
      entry => showOlder || newIds.has(entry.id) || daysBefore(entry, newest) < RECENT_WINDOW_DAYS
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function formatEntryDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}
