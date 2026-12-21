// Read-side operations for Show Announcements.

import { supabase } from '../supabaseClient';
import type { DbShowAnnouncement, ShowAnnouncement } from '@/types/announcement-types';

/** Ids per read-state request: keeps the URL short and each answer far under the row limit. */
const READ_STATE_CHUNK = 100;

/**
 * Active announcements of several shows in one request (MYK9-3330), with read status for the
 * current user. Two queries joined client-side (avoids Supabase filtered LEFT JOIN limitation).
 * The exact count comes back with the first page, so a server row limit can never cut the list
 * short without costing the usual case a second request.
 */
export async function getAnnouncementsByShows(
  showIds: readonly string[]
): Promise<ShowAnnouncement[]> {
  if (showIds.length === 0) return [];
  const now = new Date().toISOString();
  const rows = new Map<string, DbShowAnnouncement>();

  for (let from = 0; ;) {
    const { data, error, count } = await supabase
      .from('show_announcements')
      .select('*', { count: 'exact' })
      .in('show_id', [...showIds])
      .eq('is_active', true)
      .or(`expires_at.is.null,expires_at.gt.${now}`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + 999);

    if (error) throw error;
    const page = (data ?? []) as DbShowAnnouncement[];
    for (const row of page) rows.set(row.id, row);
    from += page.length;
    if (page.length === 0 || from >= (count ?? 0)) break;
  }

  const ids = [...rows.keys()];
  const readSet = new Set<string>();
  for (let start = 0; start < ids.length; start += READ_STATE_CHUNK) {
    const { data: reads, error } = await supabase
      .from('show_announcement_reads')
      .select('announcement_id')
      .in('announcement_id', ids.slice(start, start + READ_STATE_CHUNK));
    // Without the receipts every read row would look unread: fail, so the caller retries.
    if (error) throw error;
    for (const read of reads ?? []) readSet.add(read.announcement_id);
  }

  return [...rows.values()].map(a => ({ ...a, is_read: readSet.has(a.id) }));
}
