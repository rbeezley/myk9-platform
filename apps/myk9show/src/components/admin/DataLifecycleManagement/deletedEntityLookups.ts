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

/** A parent row's name and the id of ITS parent (class to trial, trial to show, show to club). */
export interface ParentRef {
  name: string;
  parentId: string | null;
}

export interface DeletedRowLookups {
  clubs: Map<string, string>;
  /** auth user id to "Name (email)". */
  deleters: Map<string, string>;
  /** Parents of the deleted rows, soft-deleted ones included, so a row still says
   *  which class, trial, show and club it came from when its parent is gone too. */
  classes: Map<string, ParentRef>;
  trials: Map<string, ParentRef>;
  shows: Map<string, ParentRef>;
}

export const emptyLookups = (): DeletedRowLookups => ({
  clubs: new Map(),
  deleters: new Map(),
  classes: new Map(),
  trials: new Map(),
  shows: new Map(),
});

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

/*
 * Classes and shows hide soft-deleted rows at the RLS layer, so a direct read
 * misses a deleted parent. The ids a direct read does not return are looked up in
 * the admin-gated deleted-list RPC. Trials are readable when deleted.
 */
async function loadClassRefs(ids: string[], into: Map<string, ParentRef>): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('classes')
      .select('id, name, trial_id')
      .in('id', ids);
    if (error) throw error;
    for (const c of data ?? []) into.set(c.id, { name: c.name, parentId: c.trial_id ?? null });
    if (ids.every(id => into.has(id))) return;
    const deleted = await supabase.rpc('get_deleted_classes');
    if (deleted.error) throw deleted.error;
    for (const c of deleted.data ?? []) {
      if (ids.includes(c.id) && !into.has(c.id)) {
        into.set(c.id, { name: c.name, parentId: c.trial_id ?? null });
      }
    }
  } catch (error) {
    logger.warn('Deleted items: class names unavailable', 'trash', { error });
  }
}

async function loadTrialRefs(ids: string[], into: Map<string, ParentRef>): Promise<void> {
  try {
    const { data, error } = await supabase.from('trials').select('id, name, show_id').in('id', ids);
    if (error) throw error;
    for (const t of data ?? []) into.set(t.id, { name: t.name, parentId: t.show_id ?? null });
  } catch (error) {
    logger.warn('Deleted items: trial names unavailable', 'trash', { error });
  }
}

async function loadShowRefs(ids: string[], into: Map<string, ParentRef>): Promise<void> {
  try {
    const { data, error } = await supabase.from('shows').select('id, name, club_id').in('id', ids);
    if (error) throw error;
    for (const s of data ?? []) into.set(s.id, { name: s.name, parentId: s.club_id ?? null });
    if (ids.every(id => into.has(id))) return;
    const deleted = await supabase.rpc('get_deleted_shows');
    if (deleted.error) throw deleted.error;
    for (const s of deleted.data ?? []) {
      if (ids.includes(s.id) && !into.has(s.id)) {
        into.set(s.id, { name: s.name, parentId: s.club_id ?? null });
      }
    }
  } catch (error) {
    logger.warn('Deleted items: show names unavailable', 'trash', { error });
  }
}

const idsOf = (refs: Map<string, ParentRef>) => [...refs.values()].map(r => r.parentId);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadRowLookups(rows: any[]): Promise<DeletedRowLookups> {
  const lookups = emptyLookups();
  const userIds = uniqueIds(rows.map(r => r.deleted_by));
  const classIds = uniqueIds(rows.map(r => r.class_id));
  const trialIds = uniqueIds(rows.map(r => r.trial_id));

  // Parents first: a class gives a trial, a trial gives a show, a show gives a club.
  await Promise.all([
    userIds.length > 0 ? loadDeleterNames(userIds, lookups.deleters) : null,
    classIds.length > 0 ? loadClassRefs(classIds, lookups.classes) : null,
  ]);
  const allTrialIds = uniqueIds([...trialIds, ...idsOf(lookups.classes)]);
  if (allTrialIds.length > 0) await loadTrialRefs(allTrialIds, lookups.trials);
  const showIds = uniqueIds([...rows.map(r => r.show_id), ...idsOf(lookups.trials)]);
  if (showIds.length > 0) await loadShowRefs(showIds, lookups.shows);
  const clubIds = uniqueIds([...rows.map(r => r.club_id), ...idsOf(lookups.shows)]);
  if (clubIds.length > 0) await loadClubNames(clubIds, lookups.clubs);
  return lookups;
}
