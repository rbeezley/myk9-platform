/**
 * Best-effort name lookups for the Deleted Items rows: the club a show belonged to
 * and who deleted a row. The deleted-row reads return ids only, so one extra read
 * per kind fills in names. A lookup that fails leaves the name out; the row still
 * renders (online-only admin utility, so these are direct reads).
 */

import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';

/** "Name (email)", either half alone, or null — rows deleted before
 *  `deleted_by` was stamped carry neither (MYK9-608). */
export function formatDeleter(name: unknown, email: unknown): string | null {
  const n = typeof name === 'string' && name.trim() ? name.trim() : null;
  const e = typeof email === 'string' && email.trim() ? email.trim() : null;
  if (n && e) return `${n} (${e})`;
  return n ?? e;
}

export interface DeletedRowLookups {
  clubs: Map<string, string>;
  /** auth user id to "Name (email)". */
  deleters: Map<string, string>;
}

export const emptyLookups = (): DeletedRowLookups => ({ clubs: new Map(), deleters: new Map() });

const uniqueIds = (values: unknown[]): string[] => [
  ...new Set(values.filter((v): v is string => typeof v === 'string' && v !== '')),
];

async function loadClubNames(ids: string[], into: Map<string, string>): Promise<void> {
  try {
    const { data, error } = await supabase.from('clubs').select('id, name').in('id', ids);
    if (error) throw error;
    for (const c of data ?? []) if (c.name) into.set(c.id, c.name);
  } catch (error) {
    logger.warn('Deleted items: club names unavailable', 'trash', { error });
  }
}

async function loadDeleterNames(ids: string[], into: Map<string, string>): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('people')
      .select('auth_user_id, first_name, last_name, email')
      .in('auth_user_id', ids);
    if (error) throw error;
    for (const p of data ?? []) {
      const text = formatDeleter(`${p.first_name ?? ''} ${p.last_name ?? ''}`, p.email);
      if (p.auth_user_id && text) into.set(p.auth_user_id, text);
    }
  } catch (error) {
    logger.warn('Deleted items: deleter names unavailable', 'trash', { error });
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadRowLookups(rows: any[]): Promise<DeletedRowLookups> {
  const lookups = emptyLookups();
  const clubIds = uniqueIds(rows.map(r => r.club_id));
  const userIds = uniqueIds(rows.map(r => r.deleted_by));
  await Promise.all([
    clubIds.length > 0 ? loadClubNames(clubIds, lookups.clubs) : null,
    userIds.length > 0 ? loadDeleterNames(userIds, lookups.deleters) : null,
  ]);
  return lookups;
}
